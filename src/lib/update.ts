import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import pc from "picocolors";
import { VERSION } from "../api/client.js";

const PACKAGE_NAME = "mirrorchyan-cli";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 1500;
const CACHE_FILE = join(homedir(), ".mirrorchyan-cli", "update-check.json");

interface UpdateCache {
  lastChecked: number;
  latestVersion: string;
}

/** npx / npm exec 运行时不提示升级，避免误导为全局安装升级 */
function isNpxExecution(): boolean {
  if (
    process.env.npm_command === "exec" ||
    process.env.npm_lifecycle_event === "npx"
  ) {
    return true;
  }
  const entry = process.argv[1] ?? "";
  return /[\\/]_npx[\\/]/.test(entry);
}

function shouldCheck(): boolean {
  if (process.env.NO_UPDATE_NOTIFIER || process.env.MIRRORCHYAN_NO_UPDATE_CHECK) {
    return false;
  }
  if (process.env.CI) {
    return false;
  }
  if (process.argv.includes("--json")) {
    return false;
  }
  if (isNpxExecution()) {
    return false;
  }
  return Boolean(process.stderr.isTTY);
}

async function readCache(): Promise<UpdateCache | null> {
  try {
    const parsed = JSON.parse(await readFile(CACHE_FILE, "utf8")) as Partial<UpdateCache>;
    if (
      typeof parsed.lastChecked === "number" &&
      typeof parsed.latestVersion === "string"
    ) {
      return { lastChecked: parsed.lastChecked, latestVersion: parsed.latestVersion };
    }
  } catch {
    // 缓存不存在或损坏时忽略
  }
  return null;
}

async function writeCache(cache: UpdateCache): Promise<void> {
  try {
    await mkdir(dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify(cache), "utf8");
  } catch {
    // 缓存写入失败不影响命令
  }
}

async function fetchLatestVersion(): Promise<string | null> {
  const response = await fetch(`https://registry.npmjs.org/${PACKAGE_NAME}/latest`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    return null;
  }

  const body = (await response.json()) as { version?: unknown };
  return typeof body.version === "string" ? body.version : null;
}

export async function checkForUpdate(): Promise<string | null> {
  if (!shouldCheck()) {
    return null;
  }

  try {
    const cache = await readCache();
    if (cache && Date.now() - cache.lastChecked <= CHECK_INTERVAL_MS) {
      return cache.latestVersion;
    }

    const latest = await fetchLatestVersion();
    if (latest) {
      await writeCache({ lastChecked: Date.now(), latestVersion: latest });
    }
    return latest;
  } catch {
    return null;
  }
}

export function isNewerVersion(latest: string, current: string): boolean {
  const parse = (version: string) =>
    version
      .replace(/^v/, "")
      .split("-")[0]
      .split(".")
      .map(part => Number.parseInt(part, 10) || 0);

  const latestParts = parse(latest);
  const currentParts = parse(current);

  for (let index = 0; index < 3; index += 1) {
    const latestPart = latestParts[index] ?? 0;
    const currentPart = currentParts[index] ?? 0;
    if (latestPart > currentPart) {
      return true;
    }
    if (latestPart < currentPart) {
      return false;
    }
  }

  return false;
}

export function printUpdateNotice(latest: string | null): void {
  if (!latest || !isNewerVersion(latest, VERSION)) {
    return;
  }

  process.stderr.write(
    `\n${pc.yellow("发现新版本")} ${pc.bold(latest)}${pc.dim(`（当前 ${VERSION}）`)}\n` +
      `${pc.dim("升级：")}${pc.cyan(`npm i -g ${PACKAGE_NAME}`)}\n`
  );
}
