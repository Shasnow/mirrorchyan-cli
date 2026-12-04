import Table from "cli-table3";
import pc from "picocolors";
import stringWidth from "string-width";

export function printTable(head: string[], rows: string[][]): void {
  const table = new Table({
    head: head.map(cell => pc.bold(cell)),
    style: {
      head: [],
      border: [],
      "padding-left": 0,
      "padding-right": 0,
    },
    chars: {
      top: "",
      "top-mid": "",
      "top-left": "",
      "top-right": "",
      bottom: "",
      "bottom-mid": "",
      "bottom-left": "",
      "bottom-right": "",
      left: "",
      "left-mid": "",
      mid: "",
      "mid-mid": "",
      right: "",
      "right-mid": "",
      middle: "  ",
    },
  });

  for (const row of rows) {
    table.push(row);
  }

  console.log(table.toString());
}

export function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

export function getTerminalWidth(): number {
  return Math.max(70, Math.min(process.stdout.columns ?? 120, 140));
}

export function displayWidth(text: string): number {
  return stringWidth(text);
}

/** 按终端显示宽度截断，中文与 emoji 不会被算成一个字符宽 */
export function truncateToWidth(text: string, maxWidth: number): string {
  const singleLine = (text ?? "").replace(/\s+/g, " ").trim();
  if (stringWidth(singleLine) <= maxWidth) {
    return singleLine;
  }

  const limit = Math.max(1, maxWidth - 1);
  let result = "";
  let width = 0;

  for (const char of singleLine) {
    const charWidth = stringWidth(char);
    if (width + charWidth > limit) {
      break;
    }
    result += char;
    width += charWidth;
  }

  return `${result}…`;
}

export function formatBytes(bytes?: number): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) {
    return "未提供";
  }

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let index = 0;

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }

  const digits = index === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[index]}`;
}
