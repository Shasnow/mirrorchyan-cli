import { Command } from "commander";
import pc from "picocolors";
import { VERSION } from "./api/client.js";
import { createDownloadCommand } from "./commands/download.js";
import { createInstallCommand } from "./commands/install.js";
import { createListCommand } from "./commands/list.js";
import { createRegisterCommand } from "./commands/register.js";
import { createSearchCommand } from "./commands/search.js";
import { createShowCommand } from "./commands/show.js";
import { createUpgradeCommand } from "./commands/upgrade.js";
import { MirrorchyanApiError, describeError } from "./lib/errors.js";
import { checkForUpdate, printUpdateNotice } from "./lib/update.js";

const program = new Command();

program
  .name("mirrorchyan")
  .description("Mirror酱命令行工具：查找、查看、安装、管理和下载 MirrorChyan 上的软件")
  .version(VERSION)
  .enablePositionalOptions();

program.addCommand(createListCommand());
program.addCommand(createSearchCommand());
program.addCommand(createShowCommand());
program.addCommand(createDownloadCommand());
program.addCommand(createInstallCommand());
program.addCommand(createRegisterCommand());
program.addCommand(createUpgradeCommand());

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
