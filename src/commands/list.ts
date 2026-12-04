import { Command } from "commander";
import pc from "picocolors";
import type { Project } from "../types.js";
import { getProjects } from "../api/projects.js";
import { listChannels, summarizePlatforms } from "../lib/platform.js";
import {
  displayWidth,
  getTerminalWidth,
  printJson,
  printTable,
  truncateToWidth,
} from "../lib/output.js";

interface ListOptions {
  type: string;
  channel?: string;
  json?: boolean;
}

export function createListCommand(): Command {
  return new Command("list")
    .description("列出 Mirror酱上的项目")
    .option("--type <type>", "项目类型：game、deps 或 all", "all")
    .option("--channel <channel>", "只显示包含指定通道的项目（stable/beta/alpha）")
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
  const type = options.type.toLowerCase();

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

export async function runList(options: ListOptions): Promise<void> {
  const projects = await getProjects();
  const filtered = filterProjects(projects, options);

  if (options.json) {
    printJson(filtered);
    return;
  }

  printProjectTable(filtered);
  console.log(pc.dim(`共 ${filtered.length} 个项目`));
}
