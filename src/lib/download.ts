import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, rename, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import pc from "picocolors";
import { MirrorchyanApiError } from "./errors.js";
import { formatBytes } from "./output.js";

export interface DownloadOptions {
  url: string;
  fallbackFilename: string;
  output?: string;
  force: boolean;
  verify: boolean;
  expectedSha256?: string;
  expectedSize?: number;
  silent?: boolean;
}

export interface DownloadResult {
  path: string;
  filename: string;
  size: number;
  sha256: string;
  verified: boolean;
}

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  "application/zip": ".zip",
  "application/x-zip-compressed": ".zip",
  "application/x-msdownload": ".exe",
  "application/vnd.microsoft.portable-executable": ".exe",
  "application/vnd.android.package-archive": ".apk",
  "application/x-7z-compressed": ".7z",
  "application/x-rar-compressed": ".rar",
  "application/gzip": ".tar.gz",
  "application/x-gzip": ".tar.gz",
  "application/x-apple-diskimage": ".dmg",
  "application/x-msi": ".msi",
};

const URL_EXTENSION_PATTERN = /\.(zip|exe|apk|7z|rar|dmg|msi|tgz|tar\.gz|tar|bin)$/i;

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/^\.+/, "")
    .trim();

  return cleaned || "download";
}

export function filenameFromContentDisposition(header: string | null): string | null {
  if (!header) {
    return null;
  }

  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (encoded?.[1]) {
    try {
      return sanitizeFilename(decodeURIComponent(encoded[1]));
    } catch {
      return sanitizeFilename(encoded[1]);
    }
  }

  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  if (plain?.[1]) {
    return sanitizeFilename(basename(plain[1].trim()));
  }

  return null;
}

export function guessExtension(contentType: string | null, url: string): string {
  if (contentType) {
    const normalized = contentType.split(";")[0].trim().toLowerCase();
    const mapped = CONTENT_TYPE_EXTENSIONS[normalized];
    if (mapped) {
      return mapped;
    }
  }

  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    // 不是合法 URL 时直接用原字符串匹配扩展名
  }

  const matched = URL_EXTENSION_PATTERN.exec(pathname);
  if (matched) {
    return matched[0].toLowerCase();
  }

  return ".bin";
}

export async function downloadFile(options: DownloadOptions): Promise<DownloadResult> {
  let response: Response;
  try {
    response = await fetch(options.url, {
      headers: { "User-Agent": "mirrorchyan-cli" },
      redirect: "follow",
    });
  } catch (error) {
    const err = error as Error;
    throw new MirrorchyanApiError(-1, `下载请求失败：${err.message}`);
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let body: { code?: number; msg?: string } | null = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }

    if (body && typeof body.code === "number") {
      throw new MirrorchyanApiError(
        body.code,
        body.msg ?? `HTTP ${response.status}`,
        response.status
      );
    }

    throw new MirrorchyanApiError(
      -1,
      `下载失败：HTTP ${response.status}`,
      response.status
    );
  }

  const filename =
    filenameFromContentDisposition(response.headers.get("content-disposition")) ??
    sanitizeFilename(options.fallbackFilename);
  const targetPath = await resolveTargetPath(options.output, filename);
  const partPath = `${targetPath}.part`;

  const targetExists = await pathExists(targetPath);
  if (targetExists && !options.force) {
    throw new MirrorchyanApiError(
      -1,
      `文件已存在：${targetPath}（使用 --force 覆盖）`
    );
  }

  await rm(partPath, { force: true });

  const expectedSize = options.expectedSize ?? contentLength(response);
  const hash = createHash("sha256");
  let received = 0;
  const reporter = createProgress(expectedSize, !options.silent);

  try {
    if (!response.body) {
      throw new MirrorchyanApiError(-1, "下载响应没有内容");
    }

    const source = Readable.fromWeb(response.body as never);
    const counter = new Transform({
      transform(chunk, _encoding, callback) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        received += buffer.length;
        hash.update(buffer);
        reporter.update(received);
        callback(null, buffer);
      },
    });

    await pipeline(source, counter, createWriteStream(partPath));
    reporter.finish();
  } catch (error) {
    await rm(partPath, { force: true }).catch(() => undefined);
    if (error instanceof MirrorchyanApiError) {
      throw error;
    }
    throw new MirrorchyanApiError(
      -1,
      `下载中断：${(error as Error).message}`
    );
  }

  const actualSize = (await stat(partPath)).size;
  const digest = hash.digest("hex");
  let verified = false;

  if (options.verify) {
    if (
      options.expectedSize !== undefined &&
      options.expectedSize > 0 &&
      actualSize !== options.expectedSize
    ) {
      await rm(partPath, { force: true });
      throw new MirrorchyanApiError(
        -1,
        `文件大小校验失败：期望 ${options.expectedSize} 字节，实际 ${actualSize} 字节`
      );
    }

    if (options.expectedSha256) {
      if (digest.toLowerCase() !== options.expectedSha256.toLowerCase()) {
        await rm(partPath, { force: true });
        throw new MirrorchyanApiError(
          -1,
          `SHA256 校验失败：期望 ${options.expectedSha256}，实际 ${digest}`
        );
      }
      verified = true;
    }
  }

  if (targetExists && options.force) {
    await rm(targetPath, { force: true });
  }
  await rename(partPath, targetPath);

  return {
    path: targetPath,
    filename,
    size: actualSize,
    sha256: digest,
    verified,
  };
}

function contentLength(response: Response): number | undefined {
  const raw = response.headers.get("content-length");
  if (!raw) {
    return undefined;
  }

  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

async function resolveTargetPath(
  output: string | undefined,
  filename: string
): Promise<string> {
  if (!output) {
    return join(process.cwd(), filename);
  }

  try {
    const info = await stat(output);
    if (info.isDirectory()) {
      return join(output, filename);
    }
  } catch {
    // 路径不存在时按文件路径处理
  }

  return output;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function createProgress(total: number | undefined, enabled: boolean) {
  const startedAt = Date.now();
  let lastPercentage = -1;

  return {
    update(received: number): void {
      if (!enabled) {
        return;
      }

      if (process.stderr.isTTY) {
        const elapsed = (Date.now() - startedAt) / 1000;
        const speed = elapsed > 0 ? received / elapsed : 0;
        const percentage =
          total && total > 0 ? Math.min(100, (received / total) * 100) : undefined;
        const line =
          percentage !== undefined
            ? `\r${pc.cyan("下载中")} ${percentage.toFixed(1).padStart(5)}%  ${formatBytes(received)} / ${formatBytes(total)}  ${formatBytes(speed)}/s`
            : `\r${pc.cyan("下载中")} ${formatBytes(received)}  ${formatBytes(speed)}/s`;
        process.stderr.write(line);
        return;
      }

      if (total && total > 0) {
        const percentage = Math.floor((received / total) * 5) * 20;
        if (percentage > lastPercentage) {
          lastPercentage = percentage;
          process.stderr.write(`已下载 ${percentage}%\n`);
        }
      }
    },
    finish(): void {
      if (enabled && process.stderr.isTTY) {
        process.stderr.write("\n");
      }
    },
  };
}
