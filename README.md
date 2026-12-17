# mirrorchyan-cli

Mirror酱（[mirrorchyan.com](https://mirrorchyan.com)）命令行工具：在终端里查找、查看、安装、管理和下载 Mirror酱上的软件，无需打开浏览器。

- 列出 / 搜索全部项目
- 查看项目最新版本、更新日志、文件大小与 SHA256
- 使用 CDK 下载安装包，自动校验大小与 SHA256，支持进度显示
- 安装托管：zip 自动解压、可自定义安装目录，升级时只覆盖包内文件并保留用户配置
- 手动登记已有安装目录，统一查看已安装 / 可升级项目并升级单个或全部项目
- 所有查询、安装与管理命令支持 `--json`，方便脚本调用

## 环境要求

- Node.js >= 18.17（依赖原生 `fetch` 与 Web Streams）

## 安装

```bash
# 全局安装
npm install -g mirrorchyan-cli

# 或直接运行
npx mirrorchyan-cli list
```

安装后可使用以下任一命令（等价）：

```bash
mirrorchyan --help
mirrorchyan-cli --help
mrc --help
```

## 快速开始

```bash
# 看看有哪些项目
mrc list

# 搜索关键词（匹配 RID、名称、简介）
mrc search MAA

# 查看 MAA 最新版本
mrc show MAA

# 下载（需要 CDK）
mrc download MAA --cdk YOUR_CDK

# 安装到托管目录并登记（需要 CDK）
mrc install MAA --cdk YOUR_CDK

# 手动登记已经装好的项目目录
mrc register MAA --path D:\Apps\MAA --version v6.23.3

# 查看已安装 / 可升级项目并升级
mrc list --installed
mrc list --upgradable
mrc upgrade --rid MAA --cdk YOUR_CDK
```

## 命令说明

### `list`

列出 Mirror酱上的项目，默认按「工具 → 依赖」排序。

| 选项 | 说明 |
| --- | --- |
| `--type <type>` | 项目类型：`game`、`deps` 或 `all`（默认 `all`） |
| `--channel <channel>` | 只显示包含指定通道（`stable` / `beta` / `alpha`）的项目 |
| `--installed` | 列出已安装（含手动登记）的项目，只读本地记录 |
| `--upgradable` | 列出存在新版本的已安装项目（无需 CDK） |
| `--json` | 以 JSON 输出 |

```bash
mrc list --type deps
mrc list --channel beta
mrc list --installed
mrc list --upgradable
mrc list --upgradable --json
```

`--installed` 与 `--upgradable` 互斥，且都不能与 `--type` / `--channel` 同时使用。

### `search <keyword>`

按关键词搜索项目，大小写不敏感，同时匹配 RID、名称和简介。无匹配时退出码为 `1`。

| 选项 | 说明 |
| --- | --- |
| `--json` | 以 JSON 输出匹配结果 |

```bash
mrc search "崩坏"
mrc search MAA --json
```

### `show <rid>`

查看项目的最新版本信息：版本号、更新类型、文件大小、SHA256、支持平台和完整发版日志。

| 选项 | 说明 |
| --- | --- |
| `--channel <channel>` | 更新通道：`stable`、`beta` 或 `alpha` |
| `--os <os>` | 操作系统：`windows`、`macos`、`linux`、`android` |
| `--arch <arch>` | CPU 架构：`x64`、`arm64`、`386`、`arm` |
| `--current-version <version>` | 当前版本号，用于判断是否已是最新 |
| `--json` | 以 JSON 输出 `{ project, platform, latest }` |

```bash
mrc show MAA --os windows --arch x64
mrc show MAA --channel beta --json
```

### `download <rid>`

下载项目安装包，**需要有效的 Mirror酱 CDK**（可在 [mirrorchyan.com](https://mirrorchyan.com) 购买）。

| 选项 | 说明 |
| --- | --- |
| `--channel <channel>` | 更新通道：`stable`、`beta` 或 `alpha` |
| `--os <os>` | 操作系统 |
| `--arch <arch>` | CPU 架构 |
| `-o, --output <path>` | 保存目录或文件路径，默认当前目录 |
| `--cdk <key>` | Mirror酱 CDK，也可用环境变量 `MIRRORCHYAN_CDK` |
| `--force` | 覆盖已存在的文件 |
| `--no-verify` | 跳过文件大小与 SHA256 校验 |
| `--json` | 以 JSON 输出下载结果 |

```bash
# 保存到当前目录
mrc download MAA --cdk YOUR_CDK

# 保存到指定目录 / 文件名
mrc download MAA --cdk YOUR_CDK -o ./downloads
mrc download MAA --cdk YOUR_CDK -o ./downloads/MAA.zip

# 使用环境变量提供 CDK
export MIRRORCHYAN_CDK=YOUR_CDK   # Windows PowerShell: $env:MIRRORCHYAN_CDK = "YOUR_CDK"
mrc download MAA
```

下载过程中的进度、警告与错误输出到 stderr；文件先写入 `.part`，校验通过后才重命名为最终文件，失败时自动清理。

### `install <rid>`

安装项目并登记到本地记录，**需要有效的 CDK**。zip 包自动解压到安装目录，其他格式保留安装包文件。

| 选项 | 说明 |
| --- | --- |
| `--channel <channel>` | 更新通道：`stable`、`beta` 或 `alpha` |
| `--os <os>` | 操作系统 |
| `--arch <arch>` | CPU 架构 |
| `--dir <path>` | 自定义安装目录（项目文件直接放入该目录） |
| `--cdk <key>` | Mirror酱 CDK，也可用环境变量 `MIRRORCHYAN_CDK` |
| `--force` | 覆盖已安装的项目（只覆盖同名文件，保留目录中的其他文件） |
| `--no-verify` | 跳过文件大小与 SHA256 校验 |
| `--json` | 以 JSON 输出安装结果 |

```bash
# 安装到默认目录 ~/.mirrorchyan-cli/apps/MAA
mrc install MAA --cdk YOUR_CDK

# 安装到自定义目录
mrc install MAA --cdk YOUR_CDK --dir D:\Apps\MAA

# 重新安装 / 覆盖更新（保留配置文件）
mrc install MAA --cdk YOUR_CDK --force
```

默认安装根目录为 `~/.mirrorchyan-cli/apps`，可通过环境变量 `MIRRORCHYAN_APPS_DIR` 修改。已安装时再次安装需加 `--force`，否则请使用 `upgrade`。

### `register <rid>`

手动登记一个已经存在的安装目录，纳入安装记录后即可用 `list --installed` / `list --upgradable` / `upgrade` 管理。不会联网下载文件。

| 选项 | 说明 |
| --- | --- |
| `--path <dir>` | 必填，已安装项目的目录（必须存在） |
| `--version <version>` | 必填，当前已安装的版本号，例如 `v6.23.3` |
| `--channel <channel>` | 更新通道：`stable`、`beta` 或 `alpha` |
| `--os <os>` | 操作系统，默认自动探测 |
| `--arch <arch>` | CPU 架构，默认自动探测 |
| `--force` | 覆盖该 RID 已有的安装/登记记录（不改动目录文件） |
| `--json` | 以 JSON 输出登记记录 |

```bash
mrc register MAA --path D:\Apps\MAA --version v6.23.3
```

### `upgrade`

升级已安装项目，**真正下载时需要有效的 CDK**（仅检查是否最新不需要 CDK）。不传 `--rid` 时升级所有可升级项目。

| 选项 | 说明 |
| --- | --- |
| `--rid <rid>` | 只升级指定项目 |
| `--cdk <key>` | Mirror酱 CDK，也可用环境变量 `MIRRORCHYAN_CDK` |
| `--no-verify` | 跳过文件大小与 SHA256 校验 |
| `--json` | 以 JSON 输出 `{ results: [...] }` |

```bash
# 升级全部可升级项目
mrc upgrade --cdk YOUR_CDK

# 只升级 MAA
mrc upgrade --rid MAA --cdk YOUR_CDK
```

单个项目失败不会中断其余项目；存在失败项时退出码为 `1`。

## 安装目录与记录

- 记录文件：`~/.mirrorchyan-cli/installed.json`
- 默认安装目录：`~/.mirrorchyan-cli/apps/<rid>/`（可用 `--dir` 或 `MIRRORCHYAN_APPS_DIR` 调整）
- 安装与升级采用**覆盖写入**：只覆盖或新增安装包内文件，**从不删除**目录中的其他文件，因此配置、缓存与用户数据会被保留；旧版本独有、新包中不存在的文件也会保留
- 写入前会预检文件/目录类型冲突（例如目标处已有同名目录而新包为文件），冲突时报错且不修改目录
- 升级时只写入新包中的文件；下载、校验或解压失败不会改动现有安装目录

## 平台与通道

- **自动探测**：未指定 `--os` / `--arch` 时，按当前系统与架构匹配；无法精确匹配时回退到 `any` 平台。
- **默认通道**：优先 `stable`，项目没有 `stable` 时取支持列表中的第一个通道。
- **别名**：`win`/`win32` → `windows`，`darwin`/`mac`/`osx` → `macos`，`amd64`/`x86_64` → `x64`，`x86`/`i386`/`ia32` → `386`，`aarch64` → `arm64`。
- 若项目在某通道/平台下没有可用资源，命令会列出该项目实际支持的组合。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `MIRRORCHYAN_CDK` | 下载用 CDK，等价于 `--cdk` |
| `MIRRORCHYAN_APPS_DIR` | 覆盖默认安装根目录，默认 `~/.mirrorchyan-cli/apps` |
| `MIRRORCHYAN_API_BASE` | 覆盖 API 基址，默认 `https://mirrorchyan.com` |
| `NO_UPDATE_NOTIFIER` / `MIRRORCHYAN_NO_UPDATE_CHECK` | 设为任意值以关闭版本更新提示 |
| `CI` | 在 CI 环境中自动跳过更新检查 |

## JSON 输出与退出码

- `--json` 模式下 stdout 只输出 JSON，错误信息输出到 stderr，便于脚本解析。
- 成功退出码为 `0`；参数错误、接口错误、下载失败等为 `1`。

```bash
mrc show MAA --json | jq '.latest.version_name'
```

## 常见错误码

| 错误码 | 含义 |
| --- | --- |
| 7001 | CDK 已过期，请更换或续费 |
| 7002 | CDK 错误，请检查输入 |
| 7003 | CDK 今日下载次数已达上限 |
| 7004 | 该 CDK 不适用于此资源 |
| 7005 | CDK 已被封禁 |
| 8001 | 该平台/通道暂无可用资源 |
| 8002 / 8003 / 8004 | 系统 / 架构 / 通道参数错误 |
| 8009 | 测试 CDK 不支持实际下载 |
| 1001 | 请求参数错误 |

## 开发

```bash
npm install
npm run dev        # 使用 tsx 直接运行 src/index.ts
npm run typecheck  # 类型检查
npm run build      # 打包到 dist/
```

### 项目结构

```
src/
├── index.ts              # CLI 入口、命令注册、全局错误处理
├── types.ts              # API 类型定义
├── api/
│   ├── client.ts         # fetch 封装、超时、错误映射
│   ├── projects.ts       # 项目列表与查找
│   └── latest.ts         # 最新版本查询
├── lib/
│   ├── platform.ts       # support 解析、平台/通道匹配
│   ├── output.ts         # 表格、JSON、字节格式化
│   ├── download.ts       # 流式下载、进度、校验
│   ├── archive.ts        # zip 识别与安全解压
│   ├── install.ts        # 下载、解压与覆盖写入
│   ├── installed.ts      # 安装记录读取/写入与可升级判断
│   └── errors.ts         # 错误类型与中文提示
└── commands/             # list / search / show / download / install / register / upgrade
```

## 说明

本工具仅调用 Mirror酱公开接口，不提供账号登录、CDK 购买或任何绕过付费的功能。下载能力取决于用户自有的有效 CDK。

## License

MIT
