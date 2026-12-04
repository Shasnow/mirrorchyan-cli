import { Command } from "commander";
import pc from "picocolors";
import { getLatestOrThrow } from "../api/latest.js";
import { findProject, getProjects } from "../api/projects.js";
import { formatSupportedPlatforms, resolvePlatform } from "../lib/platform.js";
import { formatBytes, printJson } from "../lib/output.js";

interface ShowOptions {
  channel?: string;
  os?: string;
  arch?: string;
  currentVersion?: string;
  json?: boolean;
}

export function createShowCommand(): Command {
  return new Command("show")
    .description("查看项目的最新版本信息")
    .argument("<rid>", "项目 RID，例如 MAA")
    .option("--channel <channel>", "更新通道：stable、beta 或 alpha")
    .option("--os <os>", "操作系统，例如 windows、macos、linux、android")
    .option("--arch <arch>", "CPU 架构，例如 x64、arm64、386、arm")
    .option("--current-version <version>", "当前版本号，用于判断是否已是最新")
    .option("--json", "以 JSON 输出")
    .action(async (rid: string, options: ShowOptions) => {
      await runShow(rid, options);
    });
}

export async function runShow(
  rid: string,
  options: ShowOptions
): Promise<void> {
  const projects = await getProjects();
  const project = findProject(projects, rid);
  const platform = resolvePlatform(project, {
    channel: options.channel,
    os: options.os,
    arch: options.arch,
  });
  const latest = await getLatestOrThrow(platform.rid, {
    channel: platform.channel,
    os: platform.os,
    arch: platform.arch,
    currentVersion: options.currentVersion,
  });

  if (options.json) {
    printJson({ project, platform, latest });
    return;
  }

  const lines: string[] = [
    `${pc.bold("名称")}: ${project.name}`,
    `${pc.bold("RID")}: ${project.resource}${
      platform.rid !== project.resource
        ? pc.dim(`（查询资源：${platform.rid}）`)
        : ""
    }`,
  ];

  if (project.url) {
    lines.push(`${pc.bold("主页")}: ${project.url}`);
  }

  lines.push(
    `${pc.bold("通道")}: ${platform.channel}`,
    `${pc.bold("查询平台")}: ${platform.displayOs} / ${platform.displayArch}`,
    `${pc.bold("最新版本")}: ${latest.version_name}${
      latest.version_number ? pc.dim(`（版本号 ${latest.version_number}）`) : ""
    }`,
    `${pc.bold("更新类型")}: ${latest.update_type ?? "未提供"}`,
    `${pc.bold("文件大小")}: ${formatBytes(latest.filesize)}`,
    `${pc.bold("SHA256")}: ${latest.sha256 ?? "未提供"}`,
    "",
    pc.bold("支持平台:"),
    ...formatSupportedPlatforms(project).map(item => `  - ${item}`),
    "",
    pc.bold("发版日志:"),
    latest.release_note?.trim() || "（无）"
  );

  console.log(lines.join("\n"));
}
