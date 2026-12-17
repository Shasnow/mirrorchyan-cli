import { lstat } from "node:fs/promises";
import { Command } from "commander";
import pc from "picocolors";
import { getLatest, getLatestOrThrow } from "../api/latest.js";
import { findProject, getProjects } from "../api/projects.js";
import { guessExtension } from "../lib/download.js";
import { MirrorchyanApiError, describeError } from "../lib/errors.js";
import {
  findInstalled,
  isUpgradable,
  readInstalled,
  upsertInstalled,
  writeInstalled,
  type InstalledProject,
} from "../lib/installed.js";
import { installPackage } from "../lib/install.js";
import { printJson } from "../lib/output.js";
import { resolvePlatform } from "../lib/platform.js";
import type { QueryPlatform } from "../types.js";

interface UpgradeOptions {
  rid?: string;
  cdk?: string;
  verify?: boolean;
  json?: boolean;
}

interface UpgradeResult {
  rid: string;
  name: string;
  fromVersion: string;
  toVersion: string;
  status: "upgraded" | "up-to-date" | "failed";
  path?: string;
  size?: number;
  verified?: boolean;
  error?: string;
}

interface Candidate {
  result: UpgradeResult;
  entry: InstalledProject;
  platform: QueryPlatform;
}

export function createUpgradeCommand(): Command {
  return new Command("upgrade")
    .description("升级已安装的项目（需要 CDK）")
    .option("--rid <rid>", "只升级指定项目，不传则升级所有可升级项目")
    .option("--cdk <key>", "Mirror酱 CDK，也可通过环境变量 MIRRORCHYAN_CDK 提供")
    .option("--no-verify", "跳过文件大小与 SHA256 校验")
    .option("--json", "以 JSON 输出")
    .action(async (options: UpgradeOptions) => {
      await runUpgrade(options);
    });
}

function formatError(error: unknown): string {
  if (error instanceof MirrorchyanApiError) {
    return describeError(error);
  }
  return error instanceof Error ? error.message : String(error);
}

export async function runUpgrade(options: UpgradeOptions): Promise<void> {
  const entries = await readInstalled();

  if (entries.length === 0 && !options.rid) {
    if (options.json) {
      printJson({ results: [] });
    } else {
      console.log(pc.dim("尚未安装任何项目"));
    }
    return;
  }

  let selected: InstalledProject[];
  if (options.rid) {
    const found = findInstalled(entries, options.rid);
    if (!found) {
      throw new Error(`项目 ${options.rid} 未安装`);
    }
    selected = [found];
  } else {
    selected = entries;
  }

  const results: UpgradeResult[] = [];
  const candidates: Candidate[] = [];
  const validEntries: Array<{ entry: InstalledProject; result: UpgradeResult }> = [];

  for (const entry of selected) {
    const result: UpgradeResult = {
      rid: entry.rid,
      name: entry.name,
      fromVersion: entry.version,
      toVersion: entry.version,
      status: "up-to-date",
      path: entry.path,
    };
    results.push(result);

    const dirInfo = await lstat(entry.path).catch(() => null);
    if (!dirInfo || !dirInfo.isDirectory()) {
      result.status = "failed";
      result.error = dirInfo?.isSymbolicLink()
        ? `安装目录不能是符号链接：${entry.path}，请重新登记真实目录`
        : `安装目录不存在：${entry.path}，请重新安装或重新登记`;
      continue;
    }
    validEntries.push({ entry, result });
  }

  if (validEntries.length > 0) {
    const projects = await getProjects();
    for (const { entry, result } of validEntries) {
      try {
        const project = findProject(projects, entry.rid);
        const platform = resolvePlatform(project, {
          channel: entry.channel,
          os: entry.displayOs,
          arch: entry.displayArch,
        });
        const latest = await getLatestOrThrow(platform.rid, {
          channel: platform.channel,
          os: platform.os,
          arch: platform.arch,
        });

        if (isUpgradable(entry, latest)) {
          result.toVersion = latest.version_name;
          candidates.push({ result, entry, platform });
        } else {
          result.status = "up-to-date";
          result.toVersion = entry.version;
        }
      } catch (error) {
        result.status = "failed";
        result.error = formatError(error);
        result.toVersion = entry.version;
      }
    }
  }

  let state = entries;

  if (candidates.length > 0) {
    const cdk = (options.cdk ?? process.env.MIRRORCHYAN_CDK ?? "").trim();
    if (!cdk) {
      throw new Error(
        "下载需要 Mirror酱 CDK。请使用 --cdk 或环境变量 MIRRORCHYAN_CDK 提供；可在 https://mirrorchyan.com?source=mirrorchyan-cli 购买。"
      );
    }

    for (const candidate of candidates) {
      const { result, entry, platform } = candidate;
      try {
        const response = await getLatest(platform.rid, {
          cdk,
          channel: platform.channel,
          os: platform.os,
          arch: platform.arch,
        });

        if (response.code !== 0) {
          throw new MirrorchyanApiError(response.code, response.msg);
        }
        const latest = response.data;
        if (!latest) {
          throw new MirrorchyanApiError(
            response.code,
            response.msg || "服务端未返回版本数据"
          );
        }

        if (!latest.url) {
          if (/latest|最新/i.test(response.msg ?? "")) {
            result.status = "up-to-date";
            result.toVersion = entry.version;
            continue;
          }
          throw new MirrorchyanApiError(
            8001,
            response.msg || "服务端未返回下载地址，请确认 CDK 与平台配置"
          );
        }

        const fallbackFilename = `${entry.rid}-${latest.version_name}${guessExtension(
          null,
          latest.url
        )}`;
        const installed = await installPackage({
          targetDir: entry.path,
          url: latest.url,
          version: latest.version_name,
          versionNumber: latest.version_number,
          fallbackFilename,
          verify: options.verify !== false,
          expectedSha256: latest.sha256,
          expectedSize: latest.filesize,
          silent: Boolean(options.json),
        });

        const updated: InstalledProject = {
          ...entry,
          version: latest.version_name,
          versionNumber: latest.version_number,
          extracted: installed.extracted,
          path: installed.path,
          size: installed.size,
          sha256: installed.sha256,
          verified: installed.verified,
          installedAt: new Date().toISOString(),
        };
        state = upsertInstalled(state, updated);
        await writeInstalled(state);

        result.status = "upgraded";
        result.toVersion = latest.version_name;
        result.path = installed.path;
        result.size = installed.size;
        result.verified = installed.verified;
      } catch (error) {
        result.status = "failed";
        result.error = formatError(error);
      }
    }
  }

  if (options.json) {
    printJson({ results });
  } else {
    let upgraded = 0;
    let failed = 0;
    let upToDate = 0;

    for (const result of results) {
      if (result.status === "upgraded") {
        upgraded += 1;
        console.log(
          pc.green(
            `升级完成: ${result.name} (${result.rid}) ${result.fromVersion} → ${result.toVersion}  ${result.path ?? ""}`.trimEnd()
          )
        );
      } else if (result.status === "failed") {
        failed += 1;
        console.error(
          pc.red(
            `升级失败: ${result.name} (${result.rid}): ${result.error ?? "未知错误"}`
          )
        );
      } else {
        upToDate += 1;
        console.log(pc.dim(`${result.name} 已是最新版本：${result.fromVersion}`));
      }
    }

    console.log(`升级完成 ${upgraded} 个，失败 ${failed} 个，已是最新 ${upToDate} 个`);
  }

  if (results.some(result => result.status === "failed")) {
    process.exitCode = 1;
  }
}
