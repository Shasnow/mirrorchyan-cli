import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { sanitizeFilename } from "./download.js";

export type InstallSource = "install" | "register";

export interface InstalledProject {
  rid: string;
  name: string;
  version: string;
  versionNumber?: number;
  channel: string;
  queryRid: string;
  os: string;
  arch: string;
  displayOs: string;
  displayArch: string;
  source: InstallSource;
  extracted: boolean;
  path: string;
  size?: number;
  sha256?: string;
  verified?: boolean;
  installedAt: string;
}

export interface LatestVersionInfo {
  version_name: string;
  version_number?: number;
}

const DATA_DIR = join(homedir(), ".mirrorchyan-cli");
const STATE_FILE = join(DATA_DIR, "installed.json");

export function getDefaultAppsRoot(): string {
  return process.env.MIRRORCHYAN_APPS_DIR
    ? resolve(process.env.MIRRORCHYAN_APPS_DIR)
    : join(DATA_DIR, "apps");
}

export function getInstallDir(rid: string, dir?: string): string {
  if (dir) {
    return resolve(dir);
  }
  return join(getDefaultAppsRoot(), sanitizeFilename(rid));
}

function isValidEntry(value: unknown): value is InstalledProject {
  if (!value || typeof value !== "object") {
    return false;
  }
  const entry = value as Partial<InstalledProject>;
  return (
    typeof entry.rid === "string" &&
    typeof entry.version === "string" &&
    typeof entry.path === "string"
  );
}

export async function readInstalled(): Promise<InstalledProject[]> {
  let raw: string;
  try {
    raw = await readFile(STATE_FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`已安装记录损坏：${STATE_FILE}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`已安装记录损坏：${STATE_FILE}`);
  }

  const entries: InstalledProject[] = [];
  for (const item of parsed) {
    if (!isValidEntry(item)) {
      throw new Error(`已安装记录损坏：${STATE_FILE}`);
    }
    entries.push({
      ...item,
      source: item.source === "register" ? "register" : "install",
      extracted: item.extracted !== false,
    });
  }
  return entries;
}

export async function writeInstalled(entries: InstalledProject[]): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const tmpFile = `${STATE_FILE}.tmp`;
  await writeFile(tmpFile, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
  await rm(STATE_FILE, { force: true }).catch(() => undefined);
  await rename(tmpFile, STATE_FILE);
}

export function findInstalled(
  entries: InstalledProject[],
  rid: string
): InstalledProject | undefined {
  const target = rid.trim().toLowerCase();
  return entries.find(entry => entry.rid.toLowerCase() === target);
}

export function upsertInstalled(
  entries: InstalledProject[],
  entry: InstalledProject
): InstalledProject[] {
  const target = entry.rid.trim().toLowerCase();
  const index = entries.findIndex(item => item.rid.toLowerCase() === target);
  if (index < 0) {
    return [...entries, entry];
  }
  const next = [...entries];
  next[index] = entry;
  return next;
}

export function isUpgradable(
  entry: InstalledProject,
  latest: LatestVersionInfo
): boolean {
  if (
    typeof latest.version_number === "number" &&
    latest.version_number > 0 &&
    typeof entry.versionNumber === "number" &&
    entry.versionNumber > 0
  ) {
    return latest.version_number > entry.versionNumber;
  }
  return latest.version_name !== entry.version;
}
