import type { Project } from "../types.js";
import { MirrorchyanApiError } from "../lib/errors.js";
import { requestJson } from "./client.js";

interface ProjectListResponse {
  ec: number;
  data?: Project[];
  msg?: string;
}

export async function getProjects(): Promise<Project[]> {
  const response = await requestJson<ProjectListResponse>("/api/misc/project");

  if (response.ec !== 200 || !Array.isArray(response.data)) {
    throw new MirrorchyanApiError(
      response.ec || -1,
      response.msg ?? "获取项目列表失败"
    );
  }

  return response.data;
}

export function findProject(projects: Project[], rid: string): Project {
  const target = rid.trim().toLowerCase();
  const project = projects.find(item => item.resource.toLowerCase() === target);

  if (!project) {
    throw new MirrorchyanApiError(
      -1,
      `未找到 RID 为 ${rid} 的项目，请用 list 或 search 查看可用项目`
    );
  }

  return project;
}
