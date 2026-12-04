export class MirrorchyanApiError extends Error {
  readonly code: number;
  readonly msg: string;
  readonly httpStatus?: number;

  constructor(code: number, msg: string, httpStatus?: number) {
    super(msg);
    this.name = "MirrorchyanApiError";
    this.code = code;
    this.msg = msg;
    this.httpStatus = httpStatus;
  }
}

const CODE_HINTS: Record<number, string> = {
  1001: "请求参数错误",
  7001: "CDK 已过期，请更换或续费",
  7002: "CDK 错误，请检查输入",
  7003: "CDK 今日下载次数已达上限，请明日再试",
  7004: "该 CDK 不适用于此资源",
  7005: "CDK 已被封禁，请联系 Mirror酱售后",
  8001: "该平台/通道暂无可用资源，请换个平台或通道",
  8002: "系统参数错误，请检查 --os",
  8003: "架构参数错误，请检查 --arch",
  8004: "更新通道参数错误，请检查 --channel",
  8009: "测试 CDK 不支持实际下载",
};

export function describeError(error: MirrorchyanApiError): string {
  const hint = CODE_HINTS[error.code];
  if (!hint) {
    return error.msg || "未知错误";
  }
  if (!error.msg || error.msg === "success" || hint.includes(error.msg)) {
    return hint;
  }
  return `${hint}（服务端提示：${error.msg}）`;
}
