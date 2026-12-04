import { Command } from "commander";
import pc from "picocolors";
import { getProjects } from "../api/projects.js";
import { printJson } from "../lib/output.js";
import { printProjectTable } from "./list.js";

interface SearchOptions {
  json?: boolean;
}

export function createSearchCommand(): Command {
  return new Command("search")
    .description("按关键词搜索项目（匹配 RID、名称、简介）")
    .argument("<keyword>", "搜索关键词")
    .option("--json", "以 JSON 输出")
    .action(async (keyword: string, options: SearchOptions) => {
      await runSearch(keyword, options);
    });
}

export async function runSearch(
  keyword: string,
  options: SearchOptions
): Promise<void> {
  const target = keyword.trim().toLowerCase();
  const projects = await getProjects();
  const matched = projects.filter(project => {
    return [project.resource, project.name, project.desc].some(value =>
      (value ?? "").toLowerCase().includes(target)
    );
  });

  if (options.json) {
    printJson(matched);
    if (matched.length === 0) {
      process.exitCode = 1;
    }
    return;
  }

  if (matched.length === 0) {
    console.error(pc.yellow(`未找到匹配项目：${keyword}`));
    process.exitCode = 1;
    return;
  }

  printProjectTable(matched);
  console.log(pc.dim(`共 ${matched.length} 个匹配项目`));
}
