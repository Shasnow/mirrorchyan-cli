import { chmod, mkdir, open, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import AdmZip from "adm-zip";

const ZIP_LOCAL_HEADER = 0x04034b50;
const ZIP_EMPTY_ARCHIVE = 0x06054b50;
const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

export async function isZipFile(filePath: string): Promise<boolean> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(filePath, "r");
    const buffer = Buffer.alloc(4);
    const { bytesRead } = await handle.read(buffer, 0, 4, 0);
    if (bytesRead < 4) {
      return false;
    }
    const signature = buffer.readUInt32LE(0);
    return signature === ZIP_LOCAL_HEADER || signature === ZIP_EMPTY_ARCHIVE;
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

function resolveSafeTarget(destDir: string, entryName: string): string {
  const normalized = entryName.replace(/\\/g, "/");
  if (
    normalized.includes("\u0000") ||
    normalized.startsWith("/") ||
    /^[A-Za-z]:/.test(normalized)
  ) {
    throw new Error(`压缩包包含不安全的路径：${entryName}`);
  }

  const target = resolve(destDir, normalized);
  if (target !== destDir && !target.startsWith(`${destDir}${sep}`)) {
    throw new Error(`压缩包包含越界路径：${entryName}`);
  }
  return target;
}

export async function extractZip(zipPath: string, destDir: string): Promise<void> {
  const root = resolve(destDir);
  await mkdir(root, { recursive: true });

  try {
    const zip = new AdmZip(zipPath);
    for (const entry of zip.getEntries()) {
      const unixMode = (entry.header.attr >>> 16) & 0xffff;
      if ((unixMode & S_IFMT) === S_IFLNK) {
        // 跳过符号链接，避免解压出指向目录外的链接
        continue;
      }

      const target = resolveSafeTarget(root, entry.entryName);
      const isDirectory = entry.isDirectory || entry.entryName.endsWith("/");

      if (isDirectory || target === root) {
        await mkdir(target, { recursive: true });
        continue;
      }

      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, entry.getData());
      const mode = entry.header.fileAttr;
      if (process.platform !== "win32" && mode) {
        await chmod(target, mode).catch(() => undefined);
      }
    }
  } catch (error) {
    await rm(root, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
