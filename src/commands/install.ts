import { lstat, readdir } from "node:fs/promises";
import { Command } from "commander";
import pc from "picocolors";
import { getLatest } from "../api/latest.js";
import { findProject, getProjects } from "../api/projects.js";
import { guessExtension } from "../lib/download.js";
import { MirrorchyanApiError } from "../lib/errors.js";
import {
  findInstalled,
  getInstallDir,
  readInstalled,
  upsertInstalled,
  writeInstalled,
  type InstalledProject,
} from "../lib/installed.js";
import { installPackage } from "../lib/install.js";
import { formatBytes, printJson } from "../lib/output.js";
import { resolvePlatform } from "../lib/platform.js";

interface InstallOptions {
  channel?: string;
  os?: string;
  arch?: string;
  dir?: string;
  cdk?: string;
  force?: boolean;
  verify?: boolean;
  json?: boolean;
}

export function createInstallCommand(): Command {
  return new Command("install")
    .description("安装项目：下载安装包并登记（需要 CDK）")
    .argument("<rid>", "项目 RID，例如 MAA")
    .option("--channel <channel>", "更新通道：stable、beta 或 alpha")
    .option("--os <os>", "操作系统，例如 windows、macos、linux、android")
    .option("--arch <arch>", "CPU 架构，例如 x64、arm64、386、arm")
    .option("--dir <path>", "自定义安装目录，默认为托管目录")
    .option("--cdk <key>", "Mirror酱 CDK，也可通过环境变量 MIRRORCHYAN_CDK 提供")
    .option("--force", "覆盖已安装的项目并保留目录中的其他文件")
    .option("--no-verify", "跳过文件大小与 SHA256 校验")
    .option("--json", "以 JSON 输出")
    .action(async (rid: string, options: InstallOptions) => {
      await runInstall(rid, options);
    });
}

async function assertUsableTarget(targetDir: string, force: boolean): Promise<void> {
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(targetDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return;
    }
    throw error;
  }

  if (!info.isDirectory()) {
    throw new Error(`目标路径不是目录：${targetDir}`);
  }

  if (!force) {
    const children = await readdir(targetDir);
    if (children.length > 0) {
      throw new Error(`目标目录已存在：${targetDir}（使用 --force 覆盖）`);
    }
  }
}

export async function runInstall(
  rid: string,
  options: InstallOptions
): Promise<void> {
  const cdk = (options.cdk ?? process.env.MIRRORCHYAN_CDK ?? "").trim();

  if (!cdk) {
    throw new Error(
      "下载需要 Mirror酱 CDK。请使用 --cdk 或环境变量 MIRRORCHYAN_CDK 提供；可在 https://mirrorchyan.com?source=mirrorchyan-cli 购买。"
    );
  }

  const projects = await getProjects();
  const project = findProject(projects, rid);
  const platform = resolvePlatform(project, {
    channel: options.channel,
    os: options.os,
    arch: options.arch,
  });

  const entries = await readInstalled();
  const existing = findInstalled(entries, project.resource);
  const force = Boolean(options.force);

  if (existing && !force) {
    throw new Error(
      `项目 ${existing.name}（${existing.rid}）已安装（版本 ${existing.version}），请使用 mrc upgrade --rid ${existing.rid} 或添加 --force 重新安装`
    );
  }

  const targetDir =
    options.dir !== undefined
      ? getInstallDir(project.resource, options.dir)
      : existing
        ? existing.path
        : getInstallDir(project.resource);

  await assertUsableTarget(targetDir, force);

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
      if (options.json) {
        printJson({
          rid: project.resource,
          name: project.name,
          version: latest.version_name,
          upToDate: true,
        });
      } else {
        console.log(pc.green(`已是最新版本：${latest.version_name}`));
      }
      return;
    }

    throw new MirrorchyanApiError(
      8001,
      response.msg || "服务端未返回下载地址，请确认 CDK 与平台配置"
    );
  }

  const fallbackFilename = `${project.resource}-${latest.version_name}${guessExtension(
    null,
    latest.url
  )}`;

  const result = await installPackage({
    targetDir,
    url: latest.url,
    version: latest.version_name,
    versionNumber: latest.version_number,
    fallbackFilename,
    verify: options.verify !== false,
    expectedSha256: latest.sha256,
    expectedSize: latest.filesize,
    silent: Boolean(options.json),
  });

  const entry: InstalledProject = {
    rid: project.resource,
    name: project.name,
    version: latest.version_name,
    versionNumber: latest.version_number,
    channel: platform.channel,
    queryRid: platform.rid,
    os: platform.os,
    arch: platform.arch,
    displayOs: platform.displayOs,
    displayArch: platform.displayArch,
    source: "install",
    extracted: result.extracted,
    path: result.path,
    size: result.size,
    sha256: result.sha256,
    verified: result.verified,
    installedAt: new Date().toISOString(),
  };

  await writeInstalled(upsertInstalled(entries, entry));

  if (options.json) {
    printJson({
      rid: entry.rid,
      name: entry.name,
      version: entry.version,
      channel: entry.channel,
      os: entry.displayOs,
      arch: entry.displayArch,
      source: entry.source,
      path: entry.path,
      extracted: entry.extracted,
      size: entry.size,
      sha256: entry.sha256,
      verified: entry.verified,
      installedAt: entry.installedAt,
    });
    return;
  }

  console.log(pc.green(`安装完成: ${result.path}`));
  console.log(
    `版本: ${latest.version_name}  大小: ${formatBytes(result.size)}  解压: ${
      result.extracted ? "是" : "否"
    }  校验: ${
      result.verified
        ? "通过"
        : options.verify === false
          ? "已跳过"
          : "未校验"
    }`
  );
  if (existing && existing.path !== result.path) {
    console.log(pc.dim(`原安装目录未删除：${existing.path}`));
  }
}
