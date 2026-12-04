import type { Project, QueryPlatform, SupportOption } from "../types.js";
import { MirrorchyanApiError } from "./errors.js";

const OS_ALIASES: Record<string, string> = {
  win: "windows",
  win32: "windows",
  windows: "windows",
  mac: "macos",
  macos: "macos",
  osx: "macos",
  darwin: "macos",
  linux: "linux",
  android: "android",
  any: "any",
};

const ARCH_ALIASES: Record<string, string> = {
  x64: "x64",
  x86_64: "x64",
  amd64: "x64",
  intel64: "x64",
  arm64: "arm64",
  aarch64: "arm64",
  x86: "386",
  x86_32: "386",
  i386: "386",
  "386": "386",
  ia32: "386",
  arm: "arm",
  any: "any",
};

export function normalizeOs(os: string): string {
  const key = os.trim().toLowerCase();
  return OS_ALIASES[key] ?? key;
}

export function normalizeArch(arch: string): string {
  const key = arch.trim().toLowerCase();
  return ARCH_ALIASES[key] ?? key;
}

/**
 * support 每项形如 [rid/]channel-os-arch[@displayOs-displayArch]。
 */
export function parseSupportOptions(support: string[]): SupportOption[] {
  return (support ?? []).map(item => {
    let rid: string | null = null;
    let platformPart = item;

    if (item.includes("/")) {
      const slashIndex = item.indexOf("/");
      rid = item.slice(0, slashIndex);
      platformPart = item.slice(slashIndex + 1);
    }

    let display: string[] | null = null;
    const atIndex = platformPart.indexOf("@");
    if (atIndex >= 0) {
      display = platformPart.slice(atIndex + 1).split("-");
      platformPart = platformPart.slice(0, atIndex);
      if (display.length !== 2 || display.some(value => !value)) {
        display = null;
      }
    }

    const parts = platformPart.split("-");
    return {
      rid,
      channel: parts[0],
      os: display?.[0] ?? parts[1],
      arch: display?.[1] ?? parts[2],
      pkgOs: parts[1],
      pkgArch: parts[2],
    };
  });
}

export function detectPlatform(): { os: string; arch: string } {
  let os = "";
  switch (process.platform) {
    case "win32":
      os = "windows";
      break;
    case "darwin":
      os = "macos";
      break;
    case "linux":
      os = "linux";
      break;
    case "android":
      os = "android";
      break;
    default:
      break;
  }

  let arch = "";
  switch (process.arch) {
    case "x64":
      arch = "x64";
      break;
    case "arm64":
      arch = "arm64";
      break;
    case "ia32":
      arch = "386";
      break;
    case "arm":
      arch = "arm";
      break;
    default:
      break;
  }

  return { os, arch };
}

export function listChannels(project: Project): string[] {
  return [...new Set(parseSupportOptions(project.support).map(option => option.channel))];
}

export function resolvePlatform(
  project: Project,
  input: { channel?: string; os?: string; arch?: string } = {}
): QueryPlatform {
  const options = parseSupportOptions(project.support);

  if (options.length === 0) {
    throw new MirrorchyanApiError(8001, `项目 ${project.resource} 暂未配置可用平台`);
  }

  const channels = [...new Set(options.map(option => option.channel))];
  let channel = input.channel;

  if (channel) {
    if (!channels.includes(channel)) {
      throw new MirrorchyanApiError(
        8004,
        `项目 ${project.resource} 不支持通道 ${channel}，可用通道：${channels.join(", ")}`
      );
    }
  } else {
    channel = channels.includes("stable") ? "stable" : channels[0];
  }

  const candidates = options.filter(option => option.channel === channel);
  const detected = detectPlatform();
  const wantOs = input.os ? normalizeOs(input.os) : detected.os;
  const wantArch = input.arch ? normalizeArch(input.arch) : detected.arch;
  const explicitPlatform = Boolean(input.os || input.arch);

  const osMatches = (option: SupportOption, value: string) =>
    normalizeOs(option.os) === value;
  const archMatches = (option: SupportOption, value: string) =>
    normalizeArch(option.arch) === value;

  const picked =
    (wantOs && wantArch
      ? candidates.find(
          option => osMatches(option, wantOs) && archMatches(option, wantArch)
        )
      : undefined) ??
    (wantOs
      ? candidates.find(
          option => osMatches(option, wantOs) && normalizeArch(option.arch) === "any"
        )
      : undefined) ??
    candidates.find(
      option => normalizeOs(option.os) === "any" && normalizeArch(option.arch) === "any"
    ) ??
    (explicitPlatform ? undefined : candidates[0]);

  if (!picked) {
    const supported = formatSupportedPlatforms(project).join("；");
    throw new MirrorchyanApiError(
      8001,
      `项目 ${project.resource} 在 ${channel} 通道不支持 ${wantOs || "any"}/${wantArch || "any"}，可用平台：${supported}`
    );
  }

  return {
    channel,
    os: picked.pkgOs === "any" ? "" : picked.pkgOs,
    arch: picked.pkgArch === "any" ? "" : picked.pkgArch,
    rid: picked.rid ?? project.resource,
    displayOs: picked.os,
    displayArch: picked.arch,
  };
}

export function formatSupportedPlatforms(project: Project): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const option of parseSupportOptions(project.support)) {
    const label = `${option.channel} / ${option.os} / ${option.arch}`;
    if (!seen.has(label)) {
      seen.add(label);
      result.push(label);
    }
  }

  return result;
}

export function summarizePlatforms(project: Project, max = 3): string {
  const seen = new Set<string>();

  for (const option of parseSupportOptions(project.support)) {
    const os = normalizeOs(option.os);
    const arch = normalizeArch(option.arch);
    seen.add(arch === "any" ? os : `${os}-${arch}`);
  }

  const labels = [...seen];
  if (labels.length > max) {
    return `${labels.slice(0, max).join(", ")}…`;
  }

  return labels.join(", ");
}
