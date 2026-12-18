# Acsus-Google-Thinking

**Google 思考透传 · v0.1.3**

让自定义 Google 文本模型沿用酒馆的“显示思考”和“思考强度”，提供外层过滤与请求隐私显式开关，并为网关超时、内容拦截提供清楚的错误提示。

## 第一次安装

需要已经正常安装的 SillyTavern，Node.js 20 或以上。本版按 SillyTavern 1.19.0 的宿主接口实现。

1. 在酒馆“扩展”里选择“安装扩展”，粘贴 `https://github.com/Achenono/Acsus-Google-Thinking`。
2. 刷新页面，在 API 连接面板 `Google Model` 标题右侧（Custom Models 编辑按钮旁）点击大脑图标按钮，打开“Google 思考透传”弹窗。
3. 展开“后台激活命令”，复制对应的手机 Termux 或电脑 PowerShell 命令，到**启动这份酒馆的终端**运行。先进入 SillyTavern 根目录。
4. 重启酒馆，在弹窗点击“检测”，看到“已连接 0.1.3”即可。

朋友安装的是已构建的运行文件，无需为本插件执行 `npm install` 或 `npm run build`。激活程序使用酒馆已经安装的 YAML 依赖；服务端使用酒馆自己的 Google 转换和鉴权函数。

### 本地文件安装

已经把本目录放在 `public/scripts/extensions/third-party/Acsus-Google-Thinking` 时，可直接在酒馆根目录运行：

Windows PowerShell：

```powershell
& '.\public\scripts\extensions\third-party\Acsus-Google-Thinking\install-server-plugin.ps1' -SillyTavernPath (Get-Location).Path
```

Android Termux、Linux 或 macOS 的 shell 终端：

```sh
sh './public/scripts/extensions/third-party/Acsus-Google-Thinking/install-server-plugin.sh' --host "$PWD"
```

如果扩展装在某个用户的 `data/` 目录，使用面板复制的命令；它会查找对应安装脚本。找到多份安装时会停止，避免误选。

手机在 Ubuntu / proot 环境启动酒馆时，也在同一个环境执行命令。电脑与手机是两份独立宿主，各自激活。

### 脚本具体做什么

- 安装后台入口到 `plugins/Acsus-Google-Thinking`。重复运行会同步同一份插件。
- 将当前宿主 `config.yaml` 的 `enableServerPlugins` 设为 `true`；首次发生配置变化时生成 `config.yaml.agt-backup-*` 备份。
- 保留其他配置、注释、换行，以及 `enableServerPluginsAutoUpdate` 的原值。已经启用时不会反复改写配置或创建备份。
- 源目录在 Git 的 `main` 且有有效公开 `origin` 时，后台也使用同仓库的 Git 安装。面板仓库地址可显式指定这一地址；留空则自动识别，否则本地复制。

使用自定义配置文件启动酒馆时，Windows 增加 `-ConfigPath '配置路径'`，shell 增加 `--config '配置路径'`。可先增加 `-DryRun` 或 `--dry-run` 预检。

## 平时如何使用

模型名仍在 Custom Models（自定义模型）填写，连接源选择 Google AI Studio 或 Vertex AI。显示思考和强度继续使用酒馆原生设置，点击 `Google Model` 右侧的大脑图标按钮即可打开极简设置弹窗：

- **启用思考透传**：默认开启；关闭后恢复走酒馆原生发送。
- **终端打印发送内容（世界书/提示词）**：默认开启。在启动酒馆的终端查看 AGT 转发给 Google 的正文；关闭后停止打印这些正文，设置按酒馆用户保存。
- **默认支持范围**：自动匹配 `gemini-2.5-flash/pro` 系列与 `gemini-3` 至未来更高代际的任意后缀（如 `gemini-4-carbon`、`gemini-4-pro`、`gemini-4-hydrogen` 等），并自动跳过图像、TTS（语音合成）、嵌入、`gemma` 等非文本思考型号。实际模型可用性取决于 Google 或所用代理。
- **超时自动重试**：默认最多重试 1 次，可选 0、1、2 次。只处理首个事件发出前的 502、503、504、524 和规定的连接重置；等待间隔为 1 秒、2 秒。重试就是重新提交上游请求。
- **思考签名保留楼数**：默认只发送最近 1 楼带文本签名的 AI 回复。可选 0 楼（不发）、2、3、5 楼、全部或自定义（最多 4 位数字）。只影响发出的副本，聊天记录和历史正文照常保留。工具调用签名不占楼数。
- **外层过滤与请求隐私**：默认全部开启，可在弹窗通过 4 个独立滑块随时切换，并可展开查看实时请求参数 JSON 预览：
  - 关闭常规 5 类内容过滤（`HARASSMENT`、`HATE_SPEECH`、`SEXUALLY_EXPLICIT`、`DANGEROUS_CONTENT`、`CIVIC_INTEGRITY` 设为 `OFF`）；
  - 关闭越狱特征误拦（全渠道追加 `HARM_CATEGORY_JAILBREAK: OFF`）；
  - 关闭公共议题增强说教（`generationConfig.enableEnhancedCivicAnswers: false`）；
  - 禁止上游留存单次请求日志（顶层 `store: false`）。
  - 以上设置仅控制 API 外层过滤与数据留存参数，不改变模型底层安全红线。若个别上游或代理不支持扩展字段并在首包前返回相关 HTTP 400，后台会自动剥离扩展字段（保留常规 5 类过滤设置）并重发一次；连接旧版后台时则自动隐藏新字段，升级并重启后台后完整生效。

设置按当前酒馆用户保存。关闭扩展、刷新页面或其他包装层后加载时，AGT 会安全管理自己的 `fetch` 包装。与 Acsus-Google-Prefill 同时使用时，Prefill 保持外层，续写前缀只处理一次。

AGT 可以独立运行；Acsus-Google-Prefill（助手回复预填充）是可选扩展。当前本地 Prefill 只处理 `gemini-3.8-flash` 系列，Gemini 4 的思考透传与签名回放无需它。本地 HTTP 酒馆的请求改道使用普通字符串上传，兼容电脑与安卓 Chromium 浏览器。前后台都支持后，常规酒馆发送通过请求头传递控件设置并复用原正文，旧后台仍可读取正文内的设置。

## 思考档位和错误提示

Gemini 2.5 使用酒馆原生 `thinkingBudget`（思考预算）。更高代际的自动档只传 `includeThoughts`（包含思考）；显式档位映射为：`min → minimal`（最低）、`low`（低）、`medium`（中）、`high / max → high`（高）。

若首包前出现与思考字段有关的 HTTP 400，最多降级一次：最低档改低档，其他显式档去掉档位。该机会独立于网关重试次数；没有可降级字段时直接提示错误。

任何思考或正文事件发出后，AGT 都不会自动重新生成。点击停止会取消上游请求和正在等待的重试。内容拦截、全程没有正文或工具调用、只有思考没有正文、流提前结束会给出明确提示；正常回复后的空统计尾帧不会误报空回复。Cloudflare 524 的 HTML 错误页会转换为中文错误。

后台未安装、未启用或接口不兼容时，弹窗显示未连接状态并自动展开激活命令，发送则自动回退走酒馆原生路径。检测结果缓存最多 30 秒，点击“检测”可主动刷新。已经进入后台的生成失败会显示错误，避免重发原生请求造成重复生成。

### 多轮思考签名

AGT 原样保留 Google 流中的 `thought: true` 与 `thoughtSignature`（思考签名），交给酒馆原生解析器保存。Gemini 2.5 和更高代际的连续签名文本按原分段回放，避免正文重复。工具调用保留原签名；缺失时只给 Gemini 3 及更高代际使用宿主的工具签名兜底，Gemini 2.5 保持原生工具行为。

文本回放遵循宿主 `gemini.thoughtSignatures` 开关，关闭时不回放文本签名。按转换后的 AI 回复计楼：相邻合并的多段算一楼，纯空文本和没签名的回复不占名额。分段处理参考 [Google 官方签名规则](https://ai.google.dev/gemini-api/docs/generate-content/function-calling?hl=en)。

**怎么看 Token**：打开弹窗或点“检测”，查看当前酒馆用户最近一次通过插件成功完成的请求。“本次输入”是上游返回的整次请求输入量，“本次思考”是本次生成的思考量。已带和跳过的历史思考来自签名对应的原回复，不能直接当作本次计费差额，也不要再加到“本次输入”上。

统计只在后台内存中按用户保存有限的签名指纹和数字。更新前的旧签名、重启后或缓存淘汰的记录可能无法查到。部分缺失时只合计已知用量，并提示“部分旧楼层未计入”；全部缺失时显示“历史思考未记录”。

若提示旧版后台，选择 0 楼仍不发，其余暂按最近 1 楼处理，已存设置不会自动改写。重新运行后台激活命令、重启酒馆并刷新页面后，即可自定义和查看统计。

若首包前明确收到与 `thoughtSignature` / `thought_signature` 有关的 HTTP 400，且请求确实携带签名，最多移除本次请求中 Google 分段的签名元数据并重发一次。这次兼容机会独立于档位降级和网关重试；不会删除聊天里保存的签名，不修改工具参数或回复格式定义，也不会永久关闭签名回放。实际型号的多轮能力仍需真实宿主与上游验收。

## 更新和停用

前端在酒馆扩展管理里更新。后台为 Git 安装且宿主原来开启插件自动更新时，可由宿主启动更新；也可再次执行激活命令同步。自动更新原来关闭时仍保持关闭。

本地复制安装需要再次运行激活脚本同步后台。脚本遇到后台目录有本地改动、仓库不同或 Git 分支不在 `main` 时会停止。将复制安装转为 Git 安装前，先备份并移走旧后台目录，再重新激活。

临时停用可在弹窗取消勾选“启用思考透传”；若从酒馆扩展管理禁用或删除前端，AGT 会清理触发按钮、弹窗和自己的请求包装，不会影响已有聊天记录中的原生思考框。后台目录可在停止酒馆后单独删除 `plugins/Acsus-Google-Thinking`；`enableServerPlugins` 是宿主的共用开关，应按其他后台插件的需要保留。

后台加载机制参见 [SillyTavern 官方 Server Plugin 文档（服务端插件）](https://docs.sillytavern.app/for-contributors/server-plugins/)。

## 维护者验证

源码开发分支提供构建、严格类型检查、单元与受控集成测试，以及实际 Chromium / HTTP/1.1 发送回归；运行 `main` 仅含 12 项运行白名单。

2026-11-15，极简按钮与原生弹窗改造通过 119 项本地测试、3 项 Chromium 上传回归和 16 项生命周期场景；三种弹窗路径各反复开关 20 次，受测 DOM、计时器和宿主弹窗注册均正常释放。`360/1280` 宽度与 `100%/150%` 字号的隔离原生界面检查均无横向溢出。本轮真实模型调用为 0；这些结果不等同于新版手机或 iOS 真机验收。

维护者可执行 `node scripts/preview.mjs` 打开隔离预览，或 `node scripts/check-frontend-visual.mjs` 生成布局证据。它们只读宿主原生样式、模板和弹窗代码，使用人工设置与接口，不会写真实用户配置或调用模型。

2026-11-14，`0.1.0` 已完成 Windows 与 Android 本地部署及最小真实验收：3 次极短 `gemini-4-carbon` 请求全部成功，覆盖两端思考先于正文流出、原生折叠显示与手机连续两轮签名回放。简单问题可能只返回正文和签名，可见思考由上游决定。此记录不代表所有型号、真实工具调用、后台自动更新或公开发布已验证；版本仍以面板徽章和维护者实际发布记录为准。

许可证：[AGPL-3.0-or-later](./LICENSE)（GNU Affero 通用公共许可证第 3 版或更新版本）。
