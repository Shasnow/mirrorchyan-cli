export type ProjectType = "GameTools" | "Dependencies";

export interface Project {
  type_id: ProjectType | string;
  resource: string;
  name: string;
  desc: string;
  image?: string;
  url?: string;
  support: string[];
  download: boolean;
}

export interface LatestData {
  version_name: string;
  version_number: number;
  url?: string;
  filesize?: number;
  sha256?: string;
  update_type?: "incremental" | "full";
  os: string;
  arch: string;
  channel: string;
  release_note: string;
  custom_data?: string;
  cdk_expired_time?: number;
}

export interface LatestResponse {
  code: number;
  msg: string;
  data?: LatestData;
}

export interface SupportOption {
  rid: string | null;
  channel: string;
  os: string;
  arch: string;
  pkgOs: string;
  pkgArch: string;
}

export interface QueryPlatform {
  channel: string;
  os: string;
  arch: string;
  rid: string;
  displayOs: string;
  displayArch: string;
}

export interface ResolvedLatest {
  project: Project;
  platform: QueryPlatform;
  latest: LatestData;
}
