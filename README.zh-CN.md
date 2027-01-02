<p align="center">
  <img src="docs/assets/traceglint-logo.png" width="132" height="132" alt="TraceGlint 标志">
</p>

<h1 align="center">TraceGlint</h1>

<p align="center"><a href="README.md">English</a> &nbsp;|&nbsp; <strong>简体中文</strong></p>

<p align="center"><strong>面向 AI Agent 的可编程浏览器 DevTools</strong></p>

<p align="center">
  本地浏览器观测、可编程证据查询与应用行为验证。
</p>

<p align="center">
  <a href="https://github.com/aquaori/TraceGlint/releases/tag/v0.1.0-beta-1"><img src="docs/assets/badge-release.svg" alt="版本 beta-1"></a>
  <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/LICENSE"><img src="docs/assets/badge-license.svg" alt="MIT 许可证"></a>
  <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/Cargo.toml"><img src="docs/assets/badge-rust.svg" alt="Rust 开发"></a>
  <a href="https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/traceglint-windows-x64.zip"><img src="docs/assets/badge-platform.svg" alt="Windows x64 便携版"></a>
</p>

<p align="center">
  <a href="#快速上手"><strong>开始使用 ↓</strong></a>
  &nbsp;·&nbsp; <a href="https://github.com/aquaori/TraceGlint/releases/tag/v0.1.0-beta-1">版本下载</a>
  &nbsp;·&nbsp; <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/skills/traceglint/SKILL.md">Agent Skill</a>
  &nbsp;·&nbsp; <a href="#基准测试">基准测试</a>
</p>

<p align="center"><strong>5.3 MB 独立可执行文件</strong> &nbsp;·&nbsp; <strong>约 2.5 MB 私有内存*</strong> &nbsp;·&nbsp; <strong>本地 Rust 运行时</strong></p>

<p align="center"><code>网络</code> &nbsp; <code>控制台</code> &nbsp; <code>性能</code> &nbsp; <code>内存</code> &nbsp; <code>存储</code> &nbsp; <code>传输</code></p>

## 项目简介

TraceGlint 是一个使用 Rust 构建的轻量级浏览器调试运行时，为编码 Agent 提供结构化的浏览器观测与分析能力。它通过 Chrome DevTools Protocol（CDP）接入选定的 Chromium 测试会话，也能离线分析已有的 Chrome Trace 和 V8 堆快照。

Agent 不必先将整份网络日志、控制台记录或性能文件送入模型，而是可以在本地过滤、分组、聚合和组合证据。例如，查询哪些请求失败、主线程耗时集中在哪些任务、哪些对象类别持续增长，或一次应用操作是否改变了预期状态，从而减少工具与模型之间需要传递的信息。

同一个 Rust 核心支持 CLI、原生 MCP 和 TypeScript SDK；Glint 则提供一套小型查询语言，用于组合多个已观测数据源。

## 工作流程

TraceGlint 的基本工作流是捕获、查询与验证。以内置演示为例，测试服务端有意拒绝首次保存，返回 HTTP 409；在受控重试中，服务端切换为接受同一个保存请求。网络与控制台查询显示状态从 409、1 条警告变为 204、0 条警告，独立的服务端状态检查和页面重新加载则确认确实存入了一条记录。

![TraceGlint 真实内置演示：捕获 POST 保存操作，查询 409 与 1 条警告、204 与 0 条警告，再验证已存记录从 0 增至 1，重新加载显示已保存](docs/assets/showcase-demo-zh-CN.svg)

这正是应用调试需要区分的两类证据：请求执行或断言通过，不代表业务状态一定发生了预期的变化。TraceGlint 负责采集和分析观测信息，由应用的实际状态进行独立验证。

## 快速上手

### npm

使用 npm 安装并运行（Node.js 22+）：

~~~shell
npm install -g traceglint
traceglint doctor
traceglint demo
~~~

npm 启动器会选择对应平台的 Rust 原生可执行文件。

### 便携版（可选）

[下载并解压 Windows x64 便携版](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/traceglint-windows-x64.zip)（[SHA-256 校验](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/SHA256SUMS.json)）。电脑已安装 Chrome 的话，运行：

~~~powershell
.\traceglint.exe doctor
.\traceglint.exe demo
~~~

独立可执行文件无需 Node.js 或 Rust 环境。演示使用临时浏览器配置，结束后自动清理。

接入正在运行的本地应用时，可在其实际地址启动一个隔离测试页面（需先启动应用服务）：

~~~powershell
.\traceglint.exe launch http://127.0.0.1:5173/ --ttl 120
~~~

分析已有的 Chrome 性能录制文件：

~~~powershell
.\traceglint.exe trace-focus recording.trace.json --hotspots
~~~

[本地浏览器工作流](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/launch.md) &nbsp;·&nbsp; [Agent Skill](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/skills/traceglint/SKILL.md)

## 基准测试

![TodoMVC 性能调查：两对匹配实验，总 Token 减少 55.3%，诊断耗时降低 43.3%，观测调用 6 次对比 77 次](docs/assets/benchmark-performance-light-zh-CN.svg)

![运行时资源占用：私有内存约 2.5 MB 对比 139.5 MB，工作集约 13.6 MB 对比 127.6 MB](docs/assets/benchmark-runtime-light-zh-CN.svg)

*上述私有内存是实测工作负载完成后原生 MCP 与守护进程的占用，不含浏览器和客户端。*

![网络诊断：3、24、96 和 384 次请求下的平均总 Token 与诊断耗时](docs/assets/benchmark-network-light-zh-CN.svg)

![堆内存增长调查：一对严格匹配实验的总 Token 和诊断耗时](docs/assets/benchmark-heap-light-zh-CN.svg)

![两份约 22 MB 真实 Chrome Trace 的本地分析耗时和峰值工作集，与可复用索引的 Python 脚本比较](docs/assets/benchmark-trace-light-zh-CN.svg)

Agent 诊断对比使用同一模型和推理档位，在匹配的只读任务中测试 Beta-1 与 Chrome DevTools MCP 1.17.0，双方均有共享证据入口。[全部 14 对实验、结果和测量方法（英文）→](docs/benchmark-beta-1.md)

## 核心功能

### 网络与控制台

针对特定应用操作，查询采集到的请求元数据和控制台事件。支持过滤 HTTP 4xx/5xx、区分传输失败与 HTTP 响应错误、按路径分组，并进一步读取已授权的错误上下文。例如，可以把保存失败的请求和对应的控制台警告放在同一次调查中分析。

### 性能分析

按时间窗口和线程分析 Chrome Trace，定位长任务及 CPU 采样热点，再缩小到相关活动进行细查。Trace Workbench 支持对一份已授权的本地录制文件只读取一次，随后连续执行多个有界时间窗口查询，避免每个问题都重新打开原文件。

### 内存分析

对比 V8 堆快照，定位数量增长的对象类别，并查询引用保留路径。连续快照可以帮助区分稳定缓存与持续累积的对象，引用关系则有助于判断对象为何仍然可达。

### 应用状态

检查 DOM 与布局、选定的存储项、已固定构建版本的源码映射堆栈，以及授权的 WebSocket、SSE 和自有 Worker 元数据。例如，结合特定网络响应与存储版本进行核对，或调查重新连接后是否确实观测到消息流量。这些信息可以与独立的 UI 或服务端状态检查配合使用。

## Glint

Glint 将证据筛选和组合表示为小型程序。查询支持过滤、统计、分组与字段投影，后续查询可引用前面得到的标量结果。文本 Glint 与结构化查询同样由 Rust 核心中的有界强类型查询实现处理。

~~~glint
let failures = network.requests | where status >= 400 | count
let warnings = console.events | where level == "warning" | count
return {failures:failures.count,warnings:warnings.count}
~~~

上述程序从同一次观测中返回两个计数。首次保存时两者均为 1，受控重试后均为 0。Agent 可以直接消费这个紧凑结果，而不需要将完整的事件历史传入模型。

[Glint 查询指南](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/glint-quickstart.md) &nbsp;·&nbsp; [完整保存调查示例](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/save-investigation.md)

## 集成与开发

### 使用接口

| 接口 | 用途 |
| --- | --- |
| [CLI](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/agent-entry.md) | 直接或通过脚本进行观测、查询与录制文件分析。 |
| [原生 MCP](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/native-mcp.md) | 通过原生 stdio 工具，把明确授权的观测证据提供给兼容的编码 Agent。 |
| [TypeScript SDK](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/sdk/README.md) | 为测试运行器、Agent 宿主及本地调查工作流提供类型化接口。 |
| [Agent Skill](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/skills/traceglint/SKILL.md) | 面向 Agent 的任务式使用说明，帮助有效选择工具与查询方式。 |

### 项目架构

TraceGlint 将观测、分析引擎与 Agent 使用的不同接口解耦。Rust 运行时管理本地 CDP 连接、限定范围的观测、证据保留及分析；Glint 编译为强类型查询与程序 IR，在已授权证据上执行；离线分析器可直接处理本地 Trace 和 Heap 文件，无需启动浏览器。

- `src/`：原生运行时、CDP 采集、强类型查询 IR、性能与堆分析器、原生 MCP 适配器。
- `sdk/`：ESM 实现和 TypeScript 类型声明，用于已验证的原生执行及限定范围的证据访问。
- `packaging/npm/`：轻量 Node 启动器及具有哈希校验的平台原生包打包准备。
- `skills/traceglint/`：Agent 使用指南；`lab/`：真实浏览器与录制文件的回归测试。

二次开发时，可以通过 SDK 将会话所有权、查询和本地分析器集成到自己的宿主工作流，或使用原生 MCP 为 Agent 配置一组受控工具。新增证据源、查询操作符等底层能力时，建议从共享 Rust 字段与 IR 实现入手，统一维护观测完整性、授权规则及回归测试。

### 从源码构建

Windows 原生开发需要 Rust 1.100.1、MSVC 链接器及 PowerShell 7。克隆仓库，选择 Beta-1 标签，再构建可执行文件：

~~~powershell
git clone https://github.com/aquaori/TraceGlint.git
cd TraceGlint
git checkout v0.1.0-beta-1
pwsh -NoProfile -File lab/release-build.ps1
.\target\release\traceglint.exe doctor
~~~

运行开发检查（TypeScript 和 lab 工具链需要 Node.js 22+）：

~~~powershell
cargo test --locked
npm ci --ignore-scripts
npm run typecheck
~~~

已有锁定依赖缓存时，可以使用 `lab/release-build.ps1 -Offline` 离线构建。构建脚本检查原生源码身份并重映射机器相关路径。[构建与验证指南](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/build-and-test.md) 还包含静态检查、真实浏览器测试以及发布构建复现流程。

### 本地 npm 打包预览

开发者可以依据源码中的打包脚本，从已验证构建复现 Windows npm 本地预览。当前预览包含 `traceglint-local-cli`、严格匹配版本的 `traceglint-native-win32-x64` 原生包和可选的 `traceglint-evidence-sdk`。打包流程会校验原生二进制哈希，不执行安装钩子。

[本地 npm 打包流程](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/packaging/npm/README.md) &nbsp;·&nbsp; [SDK 示例](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/sdk/README.md)

## 常见问题

**需要安装 Node.js 或 Rust 吗？** 便携版无需两者。npm 启动器需要 Node.js 22+，从源码编译原生引擎需要 Rust。

**能否接入已经启动的浏览器或 Playwright 测试？** 可以。接入明确授权的隔离测试会话，或使用 `launch` 创建并管理临时浏览器。[本地浏览器工作流](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/launch.md) 提供了相应的所有权和清理方式。

**能否在 Chrome 未运行时分析录制文件？** 可以。CLI 支持读取已有的 Chrome Trace 和 V8 Heap 文件，详见[大型录制文件分析](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/large-imports.md)。

**当前支持哪些平台？** Beta-1 提供 Windows x64 便携版。Linux x64 已通过该版本的原生及实时浏览器冒烟测试；macOS ARM64 已通过原生及离线测试。[平台验证详情](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/build-and-test.md)。

<p align="center"><a href="https://github.com/aquaori/TraceGlint/releases/tag/v0.1.0-beta-1">版本发布</a> &nbsp;·&nbsp; <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/LICENSE">MIT 许可证</a></p>
