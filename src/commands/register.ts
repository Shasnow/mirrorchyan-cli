import { lstat } from "node:fs/promises";
import { resolve } from "node:path";
import { Command } from "commander";
import pc from "picocolors";
import { findProject, getProjects } from "../api/projects.js";
import {
  findInstalled,
  readInstalled,
  upsertInstalled,
  writeInstalled,
  type InstalledProject,
} from "../lib/installed.js";
import { printJson } from "../lib/output.js";
import { resolvePlatform } from "../lib/platform.js";

interface RegisterOptions {
  path: string;
  version: string;
  channel?: string;
  os?: string;
  arch?: string;
  force?: boolean;
  json?: boolean;
}

export function createRegisterCommand(): Command {
  return new Command("register")
    .description("手动登记已安装的项目目录")
    .argument("<rid>", "项目 RID，例如 MAA")
    .requiredOption("--path <dir>", "已安装项目的目录")
    .requiredOption("--version <version>", "当前已安装的版本号")
    .option("--channel <channel>", "更新通道：stable、beta 或 alpha")
    .option("--os <os>", "操作系统，例如 windows、macos、linux、android")
    .option("--arch <arch>", "CPU 架构，例如 x64、arm64、386、arm")
    .option("--force", "覆盖该 RID 已有的安装/登记记录")
    .option("--json", "以 JSON 输出")
    .action(async (rid: string, options: RegisterOptions) => {
      await runRegister(rid, options);
    });
}

export async function runRegister(
  rid: string,
  options: RegisterOptions
): Promise<void> {
  const version = options.version.trim();
  if (!version) {
    throw new Error("版本号不能为空");
  }

  const targetDir = resolve(options.path);
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(targetDir);
  } catch {
    throw new Error(`登记目录不存在或不是目录：${targetDir}`);
  }
  if (info.isSymbolicLink()) {
    throw new Error(`登记目录不能是符号链接：${targetDir}，请使用真实目录路径`);
  }
  if (!info.isDirectory()) {
    throw new Error(`登记目录不存在或不是目录：${targetDir}`);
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
  if (existing && !options.force) {
    throw new Error(
      `项目 ${existing.name}（${existing.rid}）已安装（版本 ${existing.version}），使用 --force 覆盖登记记录`
    );
  }

  const entry: InstalledProject = {
    rid: project.resource,
    name: project.name,
    version,
    channel: platform.channel,
    queryRid: platform.rid,
    os: platform.os,
    arch: platform.arch,
    displayOs: platform.displayOs,
    displayArch: platform.displayArch,
    source: "register",
    extracted: true,
    path: targetDir,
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
      installedAt: entry.installedAt,
    });
    return;
  }

  console.log(pc.green(`已登记: ${project.name} (${entry.rid}) 版本 ${version} 路径 ${targetDir}`));
  console.log(pc.dim("升级时将覆盖同名文件，并保留目录中的其他文件"));
}
