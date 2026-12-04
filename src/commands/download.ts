import { Command } from "commander";
import pc from "picocolors";
import { getLatest } from "../api/latest.js";
import { findProject, getProjects } from "../api/projects.js";
import { downloadFile, guessExtension } from "../lib/download.js";
import { MirrorchyanApiError } from "../lib/errors.js";
import { formatBytes, printJson } from "../lib/output.js";
import { resolvePlatform } from "../lib/platform.js";

interface DownloadOptions {
  channel?: string;
  os?: string;
  arch?: string;
  output?: string;
  cdk?: string;
  force?: boolean;
  verify?: boolean;
  json?: boolean;
}

export function createDownloadCommand(): Command {
  return new Command("download")
    .description("从 Mirror酱下载项目安装包（需要 CDK）")
    .argument("<rid>", "项目 RID，例如 MAA")
    .option("--channel <channel>", "更新通道：stable、beta 或 alpha")
    .option("--os <os>", "操作系统，例如 windows、macos、linux、android")
    .option("--arch <arch>", "CPU 架构，例如 x64、arm64、386、arm")
    .option("-o, --output <path>", "保存目录或文件路径，默认为当前目录")
    .option("--cdk <key>", "Mirror酱 CDK，也可通过环境变量 MIRRORCHYAN_CDK 提供")
    .option("--force", "覆盖已存在的文件")
    .option("--no-verify", "跳过文件大小与 SHA256 校验")
    .option("--json", "以 JSON 输出")
    .action(async (rid: string, options: DownloadOptions) => {
      await runDownload(rid, options);
    });
}

export async function runDownload(
  rid: string,
  options: DownloadOptions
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
  const result = await downloadFile({
    url: latest.url,
    fallbackFilename,
    output: options.output,
    force: Boolean(options.force),
    verify: options.verify !== false,
    expectedSha256: latest.sha256,
    expectedSize: latest.filesize,
    silent: Boolean(options.json),
  });

  if (options.json) {
    printJson({
      rid: project.resource,
      name: project.name,
      version: latest.version_name,
      channel: platform.channel,
      os: platform.displayOs,
      arch: platform.displayArch,
      path: result.path,
      size: result.size,
      sha256: result.sha256,
      verified: result.verified,
      url: latest.url,
    });
    return;
  }

  console.log(pc.green(`下载完成: ${result.path}`));
  console.log(
    `版本: ${latest.version_name}  大小: ${formatBytes(result.size)}${
      result.verified
        ? "  校验: 通过"
        : options.verify === false
          ? "  校验: 已跳过"
          : ""
    }`
  );
}
