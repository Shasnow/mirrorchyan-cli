import { MirrorchyanApiError } from "../lib/errors.js";

export const VERSION = "0.1.0";

const DEFAULT_BASE = process.env.MIRRORCHYAN_API_BASE ?? "https://mirrorchyan.com";
const DEFAULT_TIMEOUT = 15_000;
const USER_AGENT = `mirrorchyan-cli/${VERSION}`;

export interface RequestOptions {
  params?: Record<string, string | number | undefined | null>;
  timeoutMs?: number;
}

function buildUrl(
  path: string,
  params?: Record<string, string | number | undefined | null>
): URL {
  const base = DEFAULT_BASE.endsWith("/") ? DEFAULT_BASE : `${DEFAULT_BASE}/`;
  const relative = path.startsWith("/") ? path.slice(1) : path;
  const url = new URL(relative, base);

  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === "") {
        continue;
      }
      url.searchParams.set(key, String(value));
    }
  }

  return url;
}

export async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = buildUrl(path, options.params);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const err = error as Error;
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      throw new MirrorchyanApiError(-1, `请求超时（${timeoutMs} 毫秒）`);
    }
    throw new MirrorchyanApiError(-1, `网络请求失败：${err.message}`);
  }

  const text = await response.text();
  let payload: unknown = null;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new MirrorchyanApiError(
        -1,
        `响应不是有效 JSON（HTTP ${response.status}）`,
        response.status
      );
    }
  }

  if (!response.ok) {
    const body = payload as { code?: number; msg?: string } | null;
    if (body && typeof body.code === "number") {
      throw new MirrorchyanApiError(
        body.code,
        body.msg ?? `HTTP ${response.status}`,
        response.status
      );
    }
    throw new MirrorchyanApiError(
      -1,
      `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`,
      response.status
    );
  }

  if (payload === null) {
    throw new MirrorchyanApiError(-1, "服务端返回空响应", response.status);
  }

  return payload as T;
}
