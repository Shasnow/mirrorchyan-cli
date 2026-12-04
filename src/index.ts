import { Command } from "commander";
import pc from "picocolors";
import { VERSION } from "./api/client.js";
import { createDownloadCommand } from "./commands/download.js";
import { createListCommand } from "./commands/list.js";
import { createSearchCommand } from "./commands/search.js";
import { createShowCommand } from "./commands/show.js";
import { MirrorchyanApiError, describeError } from "./lib/errors.js";
import { checkForUpdate, printUpdateNotice } from "./lib/update.js";

const program = new Command();

program
  .name("mirrorchyan")
  .description("Mirror酱命令行工具：查找、查看和下载 MirrorChyan 上的软件")
  .version(VERSION);

program.addCommand(createListCommand());
program.addCommand(createSearchCommand());
program.addCommand(createShowCommand());
program.addCommand(createDownloadCommand());

program.action(() => {
  program.outputHelp();
});

function handleError(error: unknown): void {
  if (error instanceof MirrorchyanApiError) {
    const label = error.code > 0 ? `错误（${error.code}）` : "错误";
    console.error(pc.red(`${label}: ${describeError(error)}`));
  } else {
    const message = error instanceof Error ? error.message : String(error);
    console.error(pc.red(`错误: ${message}`));
  }

  process.exitCode = 1;
}

const updateCheck = checkForUpdate();

program
  .parseAsync(process.argv)
  .catch(handleError)
  .finally(async () => {
    printUpdateNotice(await updateCheck);
  });
