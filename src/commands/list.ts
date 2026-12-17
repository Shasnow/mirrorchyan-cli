import { lstat } from "node:fs/promises";
import { Command } from "commander";
import pc from "picocolors";
import type { Project } from "../types.js";
import { getLatestOrThrow } from "../api/latest.js";
import { findProject, getProjects } from "../api/projects.js";
import { MirrorchyanApiError, describeError } from "../lib/errors.js";
import {
  isUpgradable,
  readInstalled,
  type InstalledProject,
} from "../lib/installed.js";
import { listChannels, resolvePlatform, summarizePlatforms } from "../lib/platform.js";
import {
  displayWidth,
  getTerminalWidth,
  printJson,
  printTable,
  truncateToWidth,
} from "../lib/output.js";

interface ListOptions {
  type?: string;
  channel?: string;
  installed?: boolean;
  upgradable?: boolean;
  json?: boolean;
}

export function createListCommand(): Command {
  return new Command("list")
    .description("列出 Mirror酱上的项目或已安装项目")
    .option("--type <type>", "项目类型：game、deps 或 all")
    .option("--channel <channel>", "只显示包含指定通道的项目（stable/beta/alpha）")
    .option("--installed", "列出已安装（含登记）的项目")
    .option("--upgradable", "列出可升级的已安装项目")
    .option("--json", "以 JSON 输出")
    .action(async (options: ListOptions) => {
      await runList(options);
    });
}

function typeWeight(project: Project): number {
  if (project.type_id === "GameTools") {
    return 0;
  }
  if (project.type_id === "Dependencies") {
    return 1;
  }
  return 2;
}

export function filterProjects(projects: Project[], options: ListOptions): Project[] {
  const type = (options.type ?? "all").toLowerCase();

  if (!["game", "deps", "all"].includes(type)) {
    throw new Error(`--type 只能是 game、deps 或 all，收到：${options.type}`);
  }

  let result = projects.filter(project => {
    if (type === "game") {
      return project.type_id === "GameTools";
    }
    if (type === "deps") {
      return project.type_id === "Dependencies";
    }
    return true;
  });

  if (options.channel) {
    const channel = options.channel.toLowerCase();
    result = result.filter(project => listChannels(project).includes(channel));
  }

  return result.sort((a, b) => typeWeight(a) - typeWeight(b));
}

const COLUMN_GAP = 2;
const TABLE_MARGIN = 2;
const MIN_FULL_DESC_WIDTH = 28;
const MIN_SIMPLE_DESC_WIDTH = 20;
const MIN_COMPACT_DESC_WIDTH = 14;
const MAX_PLATFORM_WIDTH = 24;

function maxContentWidth(header: string, values: string[]): number {
  return Math.max(displayWidth(header), ...values.map(value => displayWidth(value)));
}

/** RID 与名称始终完整显示，空间不足时依次省略平台、类型、简介列 */
export function printProjectTable(projects: Project[]): void {
  const terminalWidth = getTerminalWidth();
  const ridWidth = maxContentWidth("RID", projects.map(project => project.resource));
  const nameWidth = maxContentWidth("名称", projects.map(project => project.name));
  const typeWidth = displayWidth("类型");
  const platformWidth = Math.min(
    MAX_PLATFORM_WIDTH,
    maxContentWidth("平台", projects.map(project => summarizePlatforms(project)))
  );

  const descWidthFor = (fixedWidths: number[]): number => {
    const gaps = fixedWidths.length * COLUMN_GAP;
    const fixedWidth = fixedWidths.reduce((sum, value) => sum + value, 0);
    return terminalWidth - TABLE_MARGIN - gaps - fixedWidth;
  };

  const fullDescWidth = descWidthFor([ridWidth, nameWidth, typeWidth, platformWidth]);
  const noPlatformDescWidth = descWidthFor([ridWidth, nameWidth, typeWidth]);
  const compactDescWidth = descWidthFor([ridWidth, nameWidth]);

  if (fullDescWidth >= MIN_FULL_DESC_WIDTH) {
    printTable(
      ["RID", "名称", "类型", "平台", "简介"],
      projects.map(project => [
        project.resource,
        project.name,
        project.type_id === "Dependencies" ? "依赖" : "工具",
        truncateToWidth(summarizePlatforms(project), platformWidth),
        truncateToWidth(project.desc, fullDescWidth),
      ])
    );
    return;
  }

  if (noPlatformDescWidth >= MIN_SIMPLE_DESC_WIDTH) {
    printTable(
      ["RID", "名称", "类型", "简介"],
      projects.map(project => [
        project.resource,
        project.name,
        project.type_id === "Dependencies" ? "依赖" : "工具",
        truncateToWidth(project.desc, noPlatformDescWidth),
      ])
    );
    return;
  }

  if (compactDescWidth >= MIN_COMPACT_DESC_WIDTH) {
    printTable(
      ["RID", "名称", "简介"],
      projects.map(project => [
        project.resource,
        project.name,
        truncateToWidth(project.desc, compactDescWidth),
      ])
    );
    return;
  }

  printTable(
    ["RID", "名称"],
    projects.map(project => [project.resource, project.name])
  );
}

function sourceLabel(source: InstalledProject["source"]): string {
  return source === "register" ? "登记" : "安装";
}

async function runInstalledList(options: ListOptions): Promise<void> {
  const entries = await readInstalled();

  if (options.json) {
    printJson(entries);
    return;
  }

  if (entries.length === 0) {
    console.log(pc.dim("尚未安装任何项目，先运行 mrc install <rid>"));
    return;
  }

  printTable(
    ["RID", "名称", "版本", "通道", "平台", "来源", "安装路径"],
    entries.map(entry => [
      entry.rid,
      entry.name,
      entry.version,
      entry.channel,
      `${entry.displayOs}/${entry.displayArch}`,
      sourceLabel(entry.source),
      truncateToWidth(entry.path, 60),
    ])
  );
  console.log(pc.dim(`共 ${entries.length} 个已安装项目`));
}

interface UpgradableRow {
  rid: string;
  name: string;
  source: InstalledProject["source"];
  installedVersion: string;
  latestVersion: string;
  versionNumber?: number;
  channel: string;
  os: string;
  arch: string;
  path: string;
}

async function runUpgradableList(options: ListOptions): Promise<void> {
  const entries = await readInstalled();

  if (entries.length === 0) {
    if (options.json) {
      printJson([]);
    } else {
      console.log(pc.dim("尚未安装任何项目，先运行 mrc install <rid>"));
    }
    return;
  }

  const existing: InstalledProject[] = [];
  for (const entry of entries) {
    const info = await lstat(entry.path).catch(() => null);
    if (!info || !info.isDirectory()) {
      const reason = info?.isSymbolicLink()
        ? "安装目录不能是符号链接"
        : "安装目录不存在";
      console.error(pc.yellow(`跳过 ${entry.rid}：${reason}（${entry.path}）`));
      continue;
    }
    existing.push(entry);
  }

  if (existing.length === 0) {
    if (options.json) {
      printJson([]);
    } else {
      console.log(pc.dim("没有可检查的已安装项目"));
    }
    return;
  }

  const projects = await getProjects();
  const rows: UpgradableRow[] = [];

  for (const entry of existing) {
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

      if (!isUpgradable(entry, latest)) {
        continue;
      }

      rows.push({
        rid: entry.rid,
        name: entry.name,
        source: entry.source,
        installedVersion: entry.version,
        latestVersion: latest.version_name,
        versionNumber: latest.version_number,
        channel: entry.channel,
        os: entry.displayOs,
        arch: entry.displayArch,
        path: entry.path,
      });
    } catch (error) {
      const reason =
        error instanceof MirrorchyanApiError
          ? describeError(error)
          : error instanceof Error
            ? error.message
            : String(error);
      console.error(pc.yellow(`跳过 ${entry.rid}：${reason}`));
    }
  }

  if (options.json) {
    printJson(rows);
    return;
  }

  if (rows.length === 0) {
    console.log(pc.dim("所有已安装项目均为最新版本"));
    return;
  }

  printTable(
    ["RID", "名称", "来源", "已安装", "可升级", "通道", "平台"],
    rows.map(row => [
      row.rid,
      row.name,
      sourceLabel(row.source),
      row.installedVersion,
      row.latestVersion,
      row.channel,
      `${row.os}/${row.arch}`,
    ])
  );
  console.log(pc.dim(`共 ${rows.length} 个项目可升级`));
}

export async function runList(options: ListOptions): Promise<void> {
  if (options.installed && options.upgradable) {
    throw new Error("--installed 与 --upgradable 不能同时使用");
  }

  if (options.installed || options.upgradable) {
    if (options.type !== undefined || options.channel !== undefined) {
      throw new Error("--type/--channel 只能用于在线项目列表");
    }
    if (options.installed) {
      await runInstalledList(options);
    } else {
      await runUpgradableList(options);
    }
    return;
  }

  const projects = await getProjects();
  const filtered = filterProjects(projects, options);

  if (options.json) {
    printJson(filtered);
    return;
  }

  printProjectTable(filtered);
  console.log(pc.dim(`共 ${filtered.length} 个项目`));
}
