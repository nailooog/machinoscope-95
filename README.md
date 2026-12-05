# 读机术 95 · Machine Reader 95

> 纯前端、零外联、免权限的浏览器与机器信息自查工具。打开网页即可查看浏览器、设备、屏幕、GPU、网络、字体、指纹与安全暴露面。

读机术 95（Dujishu / Machine Reader 95）是一个运行在浏览器中的本地机器信息检测工具。它通过 HTML、JavaScript、WASM 和浏览器公开 API，读取网页无需授权即可获得的环境信息，并用 Windows 95 风格界面呈现。适合做浏览器指纹自查、设备信息查看、User-Agent 分析、WebGL / Canvas 能力检测、隐私暴露面检查与安全加固参考。

项目没有后端、没有第三方脚本，页面运行时不发起网络请求，也不申请摄像头、麦克风、定位等权限。

## 目录

- [功能特性](#功能特性)
- [快速开始](#快速开始)
- [九个探查页签](#九个探查页签)
- [移动设备型号识别](#移动设备型号识别)
- [浏览器版本与公开 CVE 关联](#浏览器版本与公开-cve-关联)
- [零外联与隐私边界](#零外联与隐私边界)
- [浏览器兼容性](#浏览器兼容性)
- [文件结构](#文件结构)
- [设备型号库同步](#设备型号库同步)
- [常见问题 FAQ](#常见问题-faq)
- [关键词 / Keywords](#关键词--keywords)
- [许可与数据来源](#许可与数据来源)

## 功能特性

- **系统信息**：操作系统、浏览器、内核、架构、语言、时区、CPU 线程、内存档位
- **显示与图形**：屏幕几何、DPR、色深、色域、媒体查询、WebGL 1/2、WebGPU、GPU 渲染预览
- **硬件与媒体**：存储配额、电池、音频能力、媒体设备数量、TTS 语音、编解码支持
- **网络与连接**：在线状态、连接类型、WebRTC 本机候选、隔离上下文、资源审计
- **稳定浏览器指纹**：Canvas、WebGL、离线音频、Math、ClientRects、字体测量与 SHA-256 指纹；语言、媒体设备枚举、WebRTC 实时值与权限状态不参与主散列
- **能力探测**：Web API、CSS、WebAssembly、JavaScript 特性矩阵
- **安全自查**：零外联审计、权限状态、浏览器版本风险、公开信息暴露面与加固建议
- **设备识别**：手机/平板 UA 型号解析，支持常见品牌中文名与市场名称映射
- **报告导出**：页面内自查报告、TXT 文本报告、完整 JSON 数据导出
- **本地运行**：无安装、无构建步骤、无网络依赖

## 快速开始

直接打开：

```text
index.html
```

或启动本地静态服务器：

```bash
python3 -m http.server 8080
```

然后访问：

```text
http://localhost:8080/
```

无需 npm install，无需前端构建，无后端接口。

## 九个探查页签

| 页签 | 主要能力 |
| --- | --- |
| 概览 | 机器画像、SHA-256 指纹、可识别度评分、设备型号、版本风险、关键发现、扫描摘要 |
| 系统与浏览器 | User-Agent、UA-CH、浏览器/内核/操作系统识别、文档环境、语言时区、插件与 MIME |
| 显示与图形 | screen / window / visualViewport、DPR、色域、媒体查询、WebGL、WebGPU、渲染预览 |
| 硬件与媒体 | CPU 线程、内存、存储配额、电池、媒体设备、音频、TTS、编解码、传感器能力 |
| 网络与连接 | 在线/连接类型、WebRTC 本机候选、隔离与上下文、Service Worker、资源审计 |
| 浏览器指纹 | Canvas / WebGL / 音频 / Math / ClientRects 指纹与字体测量、熵贡献估算 |
| 能力探测 | 200+ Web API、CSS 与 WebAssembly 特性检测 |
| 安全自查 | 零外联审计、权限矩阵、版本与 CVE 关联、暴露面、加固建议 |
| 原始数据 | 指纹信号、网络审计记录、完整 JSON 导出对象 |

## 移动设备型号识别

当 User-Agent 表明访问者是手机或平板时，读机术会按需加载本地设备型号库，将 UA 中的型号代码映射为市场名称：

```text
MHA-AL00        → 华为Mate 9
SM-G975F        → 三星Galaxy S10+
Redmi Note 8   → 红米Note 8
```

支持常见品牌中文名转换，例如 Huawei → 华为、Samsung → 三星、Redmi → 红米、OnePlus → 一加。

设备数据库来自 `@devicefarmer/stf-device-db`，包含约 4.4 万个型号代码、3.5 万台设备、3500+ 品牌。桌面环境不会加载约 1.4 MiB 的型号索引；iOS/iPadOS 不通过 UA 暴露硬件型号。

## 浏览器版本与公开 CVE 关联

读机术会识别 Chrome、Edge、Chromium、Firefox、Safari、Android WebView 等浏览器家族，并将当前版本与本地内置的公开修复版本信息做静态关联：

- 显示是否低于内置 Chromium / Firefox 参考基线
- 列出命中的公开 CVE 示例、等级、公开修复版本与在野利用状态
- 在概览页显示版本风险提示，在安全页展示完整关联结果
- 结果会进入报告和 JSON 导出

这是版本级静态关联，不是漏洞利用验证，也不代表当前设备一定可利用。内置库是人工整理的示例库，不是完整 CVE 数据库；未知 0day 无法通过普通网页被动检测。

## 零外联与隐私边界

- 页面运行时不发起任何后端接口、CDN、字体或第三方脚本请求
- `js/guard.js` 在采集器之前拦截 fetch / XHR / WebSocket / EventSource / Beacon 等网络调用
- WebRTC 的 `iceServers` 会被清空，只收集本机 ICE 候选，不访问 STUN/TURN
- CSP 设置 `connect-src 'none'`，从策略层禁止网络连接
- 不申请摄像头、麦克风、定位、通知、蓝牙、USB、串口、HID、剪贴板读取等权限
- 不读取 Cookie 值、本地文件、通讯录或其他站点数据
- 不写入 localStorage / IndexedDB / Cookie，不注册 Service Worker
- 所有数据仅在当前标签页内存中计算，关闭页面即消失

页面无法约束浏览器扩展、操作系统或网络层自身的行为；零外联边界针对读机术页面自身。

## 浏览器兼容性

| 浏览器 | 建议 |
| --- | --- |
| Chrome / Edge / Chromium 最新版 | 推荐，能力覆盖最全 |
| Firefox 最新版 | 可用，部分 Chromium 专属 API 会优雅降级 |
| Safari 最新版 | 可用，部分能力受安全上下文与版本限制 |
| Android WebView | 可读取基础信息与版本风险 |
| 旧版浏览器 | 页面需 ES2017+；版本关联仍会尽量给出更新提示 |

## 文件结构

```text
index.html                        主页面与 Windows 95 桌面外壳
css/app.css                       界面样式
js/
  guard.js                        零外联守卫
  core.js                         工具、页签与采集器注册
  browser-security.js             浏览器版本与公开 CVE 关联
  device-model.js                 移动设备型号识别
  app.js                          页面渲染、扫描流程与导出
  data/
    device-db.js                  压缩设备型号索引
    browser-advisories.js         公开 CVE 示例库
  collectors/
    system.js                     系统与浏览器
    display.js                    显示与图形
    gpu.js                        GPU 与渲染
    hardware.js                   硬件与媒体
    network.js                    网络与连接
    fonts.js                      系统字体
    fingerprint.js                指纹与熵
    capabilities.js               Web API / CSS / WASM 能力
    security.js                   安全暴露面与加固建议
data/
  devices.json                    原始设备数据库
  devices.meta.json               版本、哈希与完整性元数据
  devices.LICENSE                 数据许可证
  devices.NOTICE                  上游来源与商标说明
scripts/
  build-device-db.mjs             生成压缩设备索引
  sync-device-db.mjs              从 npm 同步设备数据库
.github/workflows/
  sync-device-db.yml              每日设备数据库同步工作流
vendor/classic-stylesheets/       Windows 95 主题资源
```

## 设备型号库同步

`.github/workflows/sync-device-db.yml` 每天从 npm 同步 `@devicefarmer/stf-device-db` 的 `dist/devices.json`，校验 tarball 完整性，并重新生成 `js/data/device-db.js`。

本地校验：

```bash
node scripts/build-device-db.mjs --check
node scripts/sync-device-db.mjs --dry-run
```

## 常见问题 FAQ

### 读机术会把我看到的数据上传吗？

不会。页面没有后端接口，运行时不发起网络请求，所有读取和计算都在当前标签页完成。

### 需要安装依赖或构建吗？

不需要。直接打开 `index.html` 或使用任意静态文件服务器即可。

### 为什么读不到公网 IP、ISP、Wi-Fi 名称或 MAC 地址？

这些信息需要后端服务、系统权限或原生程序，普通网页无法被动获取。读机术不使用外部 IP 查询服务，也不会扫描内网。

### 浏览器版本命中 CVE 就代表能被利用吗？

不代表。命中只表示版本低于某个公开修复版本的静态关联结果，不构成可利用性证明；未知 0day 也无法通过网页检测。

### 为什么无痕模式 / 隐私模式下的指纹会变？

主指纹只使用跨浏览器模式稳定的信号。`navigator.languages`、媒体设备枚举、WebRTC 候选、权限状态等容易随无痕模式或上下文变化的值不参与主散列。若开启无痕模式后仍变化，通常是 Canvas/WebGL/音频被扩展、抗指纹设置或浏览器版本改写了；可对比“原始数据”里的各个信号定位原因。

### 为什么有些字段显示“未暴露 / 不适用”？

浏览器会因隐私设置、安全上下文、权限状态或 API 版本限制隐藏部分信息。读机术只展示网页确实能读到的内容。

### 手机上为什么有时识别不到具体型号？

部分浏览器会精简或伪造 User-Agent，iOS/iPadOS 也不通过 UA 暴露硬件型号；读机术只会显示可信的解析结果。

### 为什么界面是 Windows 95 风格？

使用 `classic-stylesheets` 的 Windows 95 主题，纯 CSS 本地资源，不加载外部字体或图片。

## 关键词 / Keywords

浏览器指纹检测、浏览器信息检测、设备信息检测、User-Agent 解析、UA-CH、WebGL 指纹、Canvas 指纹、音频指纹、字体检测、屏幕分辨率检测、GPU 信息、Web API 检测、WebAssembly 检测、移动设备型号识别、MHA-AL00、华为 Mate 9、浏览器版本检测、公开 CVE、n-day、零外联、无后端、纯前端、本地工具、Windows 95 UI、browser fingerprint checker, device information detection, user agent parser, WebGL fingerprint, Canvas fingerprint, client hints, privacy self-check, zero egress, client-side security tool.

## 许可与数据来源

- Windows 95 主题：`classic-stylesheets`（MIT），作者 Niels Sonnich Poulsen；见 `vendor/classic-stylesheets/LICENSE`
- 图标：KDE Classic 图标集；见 `vendor/classic-stylesheets/icons/LICENSE`
- 设备数据库：`@devicefarmer/stf-device-db`，CC-BY-SA-4.0；上游来源包含 Google Play Supported Devices、LineageOS Wiki 与 Wikidata；见 `data/devices.LICENSE`、`data/devices.NOTICE`
- 设备与品牌名称是其各自权利人的商标

设备型号库与品牌/设备名称按 CC-BY-SA-4.0 共享；再分发时请保留相应许可证与来源说明。
