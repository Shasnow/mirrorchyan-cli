import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { Stats } from "node:fs";
import { extractZip, isZipFile } from "./archive.js";
import { downloadFile } from "./download.js";

export interface InstallPackageInput {
  targetDir: string;
  url: string;
  version: string;
  versionNumber?: number;
  fallbackFilename: string;
  verify: boolean;
  expectedSha256?: string;
  expectedSize?: number;
  silent?: boolean;
}

export interface InstallPackageResult {
  path: string;
  extracted: boolean;
  size: number;
  sha256: string;
  verified: boolean;
}

interface PayloadEntry {
  relPath: string;
  absPath: string;
  kind: "file" | "directory";
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function collectPayloadEntries(sourceDir: string): Promise<PayloadEntry[]> {
  const entries: PayloadEntry[] = [];
  const seenDirs = new Set<string>();

  const ensureDir = (rel: string) => {
    if (!rel || seenDirs.has(rel)) {
      return;
    }
    const parts = rel.split(sep);
    for (let index = 1; index <= parts.length; index += 1) {
      const current = parts.slice(0, index).join(sep);
      if (!seenDirs.has(current)) {
        seenDirs.add(current);
        entries.push({
          relPath: current,
          absPath: join(sourceDir, current),
          kind: "directory",
        });
      }
    }
  };

  const walk = async (dir: string, prefix: string) => {
    const items = await readdir(dir, { withFileTypes: true });
    for (const item of items) {
      const rel = prefix ? join(prefix, item.name) : item.name;
      if (item.isSymbolicLink()) {
        // 忽略符号链接，不写入目标目录
        continue;
      }
      if (item.isDirectory()) {
        ensureDir(rel);
        await walk(join(dir, item.name), rel);
        continue;
      }
      if (item.isFile()) {
        ensureDir(prefix);
        entries.push({
          relPath: rel,
          absPath: join(dir, item.name),
          kind: "file",
        });
      }
    }
  };

  await walk(sourceDir, "");
  return entries;
}

/** 将 sourceDir 中的文件覆盖写入 targetDir；不删除 targetDir 中已有的其他文件 */
async function overlayDirectory(sourceDir: string, targetDir: string): Promise<void> {
  const entries = await collectPayloadEntries(sourceDir);
  if (entries.length === 0) {
    await mkdir(targetDir, { recursive: true });
    return;
  }

  // 预检：先确认所有路径没有文件/目录/符号链接冲突，避免写入中途失败
  for (const entry of entries) {
    const target = join(targetDir, entry.relPath);
    const info = await lstatOrNull(target);
    if (!info) {
      continue;
    }
    if (info.isSymbolicLink()) {
      throw new Error(`无法覆盖：${entry.relPath}（目标为符号链接）`);
    }
    if (entry.kind === "directory" && !info.isDirectory()) {
      throw new Error(`无法覆盖：${entry.relPath}（目标已是文件）`);
    }
    if (entry.kind === "file" && !info.isFile()) {
      throw new Error(`无法覆盖：${entry.relPath}（目标已是目录）`);
    }
  }

  await mkdir(targetDir, { recursive: true });
  let fileIndex = 0;

  for (const entry of entries) {
    const target = join(targetDir, entry.relPath);
    if (entry.kind === "directory") {
      await mkdir(target, { recursive: true });
      continue;
    }

    await mkdir(dirname(target), { recursive: true });
    const tempTarget = join(
      dirname(target),
      `.${basename(target)}.tmp-${Date.now()}-${fileIndex}`
    );
    fileIndex += 1;

    try {
      await copyFile(entry.absPath, tempTarget);
      if (process.platform !== "win32") {
        const mode = (await lstat(entry.absPath)).mode & 0o777;
        if (mode) {
          await chmod(tempTarget, mode).catch(() => undefined);
        }
      }
      await rm(target, { force: true });
      await rename(tempTarget, target);
    } catch (error) {
      await rm(tempTarget, { force: true }).catch(() => undefined);
      throw error;
    }
  }
}

export async function installPackage(
  input: InstallPackageInput
): Promise<InstallPackageResult> {
  const targetDir = resolve(input.targetDir);
  const parentDir = dirname(targetDir);
  const base = basename(targetDir);

  const existing = await lstatOrNull(targetDir);
  if (existing && !existing.isDirectory()) {
    throw new Error(`目标路径不是目录：${targetDir}`);
  }

  await mkdir(parentDir, { recursive: true });
  const stagingDir = join(parentDir, `.${base}-tmp-${Date.now()}`);

  try {
    await mkdir(stagingDir, { recursive: true });
    const downloaded = await downloadFile({
      url: input.url,
      fallbackFilename: input.fallbackFilename,
      output: stagingDir,
      force: false,
      verify: input.verify,
      expectedSha256: input.expectedSha256,
      expectedSize: input.expectedSize,
      silent: input.silent,
    });

    const payloadDir = join(stagingDir, "payload");
    let extracted = false;
    if (await isZipFile(downloaded.path)) {
      await extractZip(downloaded.path, payloadDir);
      extracted = true;
      await rm(downloaded.path, { force: true }).catch(() => undefined);
    } else {
      await mkdir(payloadDir, { recursive: true });
      await rename(downloaded.path, join(payloadDir, basename(downloaded.path)));
    }

    await overlayDirectory(payloadDir, targetDir);

    return {
      path: targetDir,
      extracted,
      size: downloaded.size,
      sha256: downloaded.sha256,
      verified: downloaded.verified,
    };
  } finally {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
