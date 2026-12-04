import type { LatestData, LatestResponse } from "../types.js";
import { MirrorchyanApiError } from "../lib/errors.js";
import { requestJson } from "./client.js";

export interface LatestQuery {
  currentVersion?: string;
  cdk?: string;
  os?: string;
  arch?: string;
  channel?: string;
}

export function getLatest(rid: string, query: LatestQuery = {}): Promise<LatestResponse> {
  return requestJson<LatestResponse>(
    `/api/resources/${encodeURIComponent(rid)}/latest`,
    {
      params: {
        current_version: query.currentVersion,
        cdk: query.cdk,
        user_agent: "mirrorchyan-cli",
        os: query.os,
        arch: query.arch,
        channel: query.channel,
      },
    }
  );
}

export async function getLatestOrThrow(
  rid: string,
  query: LatestQuery = {}
): Promise<LatestData> {
  const response = await getLatest(rid, query);

  if (response.code !== 0) {
    throw new MirrorchyanApiError(response.code, response.msg);
  }

  if (!response.data) {
    throw new MirrorchyanApiError(
      response.code,
      response.msg || "服务端未返回版本数据"
    );
  }

  return response.data;
}
