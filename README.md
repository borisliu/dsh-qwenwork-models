# dsh-qwenwork-models — QwenWork Models for DeepSeek Harness

把**你本机已安装并已登录**的「千问办公」(QwenWork) 桌面端对话模型，注册成
DeepSeek Harness 的一个模型 provider，于是模型选择器里会多出一个「千问办公」分组。

支持两种部署形态：公共版，以及**旗舰版（premiumIam 专属部署）**——旗舰版的网关域名、
模型清单和协议都与公共版不同，插件会自动按账号实际情况适配。

---

## 使用前提（请先读完）

- **Windows**：需要本机已安装并**由你本人登录**的千问办公桌面端。
- **Linux**：同样需要本机已登录的千问办公桌面端。桌面端把 safeStorage 主密钥存在
  **系统钥匙环（Secret Service，条目 `application=QwenWorkCN`）**里，插件会**只读**地取出它，
  再解密桌面端写下的 `engine-maas-key.dat`。读取后端优先 `secret-tool`，其次 `python3-dbus`；
  两者都不可用时，可改用设置页里的 **「网页登录添加账号」**，那条链路只走官方 HTTPS 接口，
  不依赖本机任何加密文件。
- **macOS**：同样需要本机已登录的千问办公桌面端。桌面端把 safeStorage 主密钥存在
  **登录钥匙环的通用密码条目**（服务名 `QwenWorkCN Safe Storage`、账户名 `QwenWorkCN Key`）里，
  插件会**只读**地取出它，再解密桌面端写下的 `auth-v2.dat`。读取只调用系统的
  `security find-generic-password`；首次访问若被系统拦下，允许一次即可。
  钥匙环读不到时，同样可改用 **「网页登录添加账号」**。
- 无论哪个平台，插件都**不代为登录、不伪造身份、不分享或导出账号**；
  凭证过期或授权失效时只提示你自己去恢复。
- **这是非官方的本地集成**，与千问办公/阿里无隶属关系，也未获其认可或授权。它可能因客户端更新而失效。
- **账号风险自负**：使用厂商客户端的凭证访问其服务，可能违反其服务条款，并可能导致账号被限制。请只在你自己的账号、自己能承担的范围内使用。

如果你在找一个官方支持、条款明确的模型接入方式，请使用厂商提供的正式 API，而不是本插件。

---

## 功能

- 把千问办公的对话模型注册为 Harness provider `qwenwork`
- **模型目录跟随账号**：内置旗舰版清单，并从桌面端留存的目录里发现新模型；每个模型带协议、视觉能力、上下文窗口
- **两种上游协议自动路由**：OpenAI 兼容端点与 Anthropic Messages 端点，按模型逐个选择
- **凭证自愈**：磁盘缓存里的凭证过期时，用桌面端登录态重新签发，客户端没开也能继续用
- 多账号池：账号启用/停用/删除、会话粘性、故障切换、当前使用账号固定
- 凭证到期前自动续签（使用服务端 exchange 接口，不自动发聊天、不伪造登录）
- 看护式保活：定时巡检，失效只标记并提示，不自动登录
- 每个模型可单独开关、设置上下文窗口、设置输入类型
- 账号状态与积分余额展示（余额需该账号有查询授权）

## 可用模型（旗舰版实测）

旗舰版服务端下发的目录里有 9 个模型。其中 5 个走 OpenAI 兼容端点，4 个只认 Anthropic Messages 协议——
**同一个模型 id 在错误的端点上会被上游判成 `invalid_model_id`**，插件按目录自动分流。

| 模型 id | 显示名 | 协议 | 图片输入 | 上下文 |
| --- | --- | --- | --- | --- |
| `pro` | 高级 Pro（默认） | OpenAI 兼容 | 否 | 1M |
| `deepseek-v4-pro` | Deepseek-V4-Pro | OpenAI 兼容 | 是 | 1M |
| `deepseek-flash` | DeepSeek-V4.1-Flash | OpenAI 兼容 | 是 | 1M |
| `glm-5.3` | GLM-5.3 | OpenAI 兼容 | 否 | 1M |
| `glm-5.3-flash` | GLM-5.3-Flash | OpenAI 兼容 | 是 | 1M |
| `flash` | 标准 Standard | Anthropic | 否 | 1M |
| `qwen4-max` | Qwen4-Max | Anthropic | 否 | 1M |
| `qwen3.8-max-preview` | Qwen3.8-Max | Anthropic | 否 | 1M |
| `qwen3.8-flash` | Qwen3.8-Flash | Anthropic | 否 | 1M |

- 图片输入是真机探测结论：给模型发一张纯色 PNG 看它能否答对颜色。
  `deepseek-flash`、`glm-5.3-flash` 实测可用；`glm-5.3`、`pro` 上游返回 400；
  Anthropic 那一路的上游不接受图片入参（同样 400）。
- 目录标注的视觉能力（服务端 `is_vl`）在 Anthropic 端点上并不成立，所以那一律按纯文本处理。
- 公共版部署的模型 id 与旗舰版不同，插件会在桌面端目录里读到实际可用的清单并覆盖内置表。

## 平台支持

| 能力 | Windows | Linux | macOS |
| --- | --- | --- | --- |
| 加载插件、列出模型目录 | ✅ | ✅ | ✅ |
| 读取桌面端凭证（客户端模式） | ✅ DPAPI | ✅ 系统钥匙环 | ✅ 登录钥匙环 |
| 网页登录添加账号 | ✅ | ✅ | ✅ |
| 账号池凭证落盘 | ✅ DPAPI | ✅ AES-256-GCM（密钥 0600） | ✅ AES-256-GCM（密钥 0600） |

- **Windows**：桌面端把 safeStorage 主密钥放在 `Local State` 里，由 DPAPI 封装。
- **Linux**：桌面端把同一把密钥放在**系统钥匙环**（Secret Service，条目 `application=QwenWorkCN`），
  插件按 Chromium 的 PBKDF2 规则派生出 AES-128 密钥来解 `v11` 密文；**只读，不新增/修改/删除任何条目**。
  前提是 `gnome-keyring`（或 KWallet）已解锁，且装了 `secret-tool` 或 `python3-dbus`。
- **macOS**：桌面端把同一把密钥放在**登录钥匙环**的通用密码条目
  （服务名 `QwenWorkCN Safe Storage`、账户名 `QwenWorkCN Key`），
  插件按 Chromium 的 PBKDF2 规则（1003 轮）派生 AES-128 密钥来解 `v10` 密文；
  **只读，不新增/修改/删除任何条目**。
- 钥匙环不可用时，插件会给出可读的提示，请改用**设置 → 千问办公模型 → 网页登录添加账号**。
- 三个平台的密文格式并不相同（Windows `v10`/GCM、Linux `v11`/CBC、macOS `v10`/CBC），
  插件按**文件头 + 密钥长度**分派，不看运行平台，因此同一份密文在任何机器上都是同一条规则解开。

## 安装

```
plugin_manager install_bundle  target=<本包目录或已安装位置>
```

或通过插件市场安装（若已上架）。

从本地目录安装时，包管理器会记成 `link:`（软链到源码目录）。**改源码即时生效**，
不用反复重装；如果你的包管理器把本地目录记成 `file:`（硬链副本），
那么编辑源码后必须重新执行一次安装，副本才会更新。

## 怎么用

1. 启动并登录千问办公桌面端。
2. 打开任意对话 → 点右下角模型名 → 选「千问办公」→ 选模型。
3. 设置 → 千问办公模型 里可管理账号池、保活看护与模型设置。

## 配置

```yaml
- id: qwenwork-models
  name: '@qwenwork-tools/dsh-qwenwork-models'
  config:
    contextWindow: 200000    # 兜底上下文窗口；模型目录里有值时以目录为准
    maxOutputTokens: 8192
    requestTimeoutMs: 180000
    idleTimeoutMs: 90000
```

## 凭证与隐私

- 客户端模式：凭证仅在进程内存中使用。
- 加入账号池后：凭证与续签结果落盘加密，位置为
  - Windows：`%LOCALAPPDATA%/dsh-qwenwork-models/`，用 **Windows CurrentUser DPAPI** 加密，原子写入；
  - 其它平台：`$XDG_CONFIG_HOME/dsh-qwenwork-models/`（默认 `~/.config/dsh-qwenwork-models/`），
    用 **AES-256-GCM** 加密，主密钥单独放在同目录的 `vault.key`（权限 0600），原子写入。
- 桌面端的加密文件（Windows 的 `auth-v2.dat` / `Local State`、Linux 的 `auth-v2.dat`、
  macOS 的 `auth-v2.dat`、`engine-maas-key.dat`）只读取，不写入、不修改；
  Linux 上也不修改系统钥匙环里的任何条目，macOS 上同样只读登录钥匙环，不新增/修改/删除条目。
- 不打印、不导出密钥；管理接口限制本机、同源、JSON 与自定义管理头。
- 卸载插件不会自动删除账号池文件。

## 边界

- 不 import `@deepseek-ai/dsh-llm`（`link:` 安装解析不到 app.asar 内包），实现同构适配器对象。
- 不代为伪造登录态；授权失效时提示用户恢复。
- 流式转换覆盖文本、推理、工具调用，并回传 usage；两种协议产出同一套 chunk 语义。
- 若厂商改变协议或增加原生安全校验，插件会明确报错而不是绕过。

## 已知限制

- 凭证有效期由服务端决定（约 2 小时），插件靠持续续签与重新签发维持可用；
  登录态本身过期时仍需在千问办公重新登录。
- **Linux 需要可用的系统钥匙环**：`gnome-keyring`（或 KWallet）已解锁，且本机装有
  `secret-tool` 或 `python3-dbus`。钥匙环不可用时只能用「网页登录添加账号」。
- **macOS 需要能读登录钥匙环**：桌面端登录过一次，钥匙串已解锁。
  macOS 首次访问钥匙环条目时可能弹一次授权窗，允许后不再询问；
  读不到时同样只能用「网页登录添加账号」。
- **macOS 上桌面端不写 MaaS 凭证缓存**：插件会直接用桌面端登录态重新签发，
  行为与其它平台一致，只是少了「读缓存」这一步。
- 模型目录以桌面端留存的目录为准；桌面端从未启动过时只能用内置清单。
- 图片能力按模型逐个实测，不是所有模型都支持；设置里给不支持的模型勾了「图片」会被上游拒绝。
- 推理模型会先消耗推理 token，`max_tokens` 给太小可能只拿到推理、正文为空。
- 网页登录链路通过模拟流程与安全回归测试，尚未覆盖所有真实环境。

## 许可

MIT
