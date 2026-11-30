# 上架指引（dsh-qwenwork-models）

已做到可以直接发布的状态。剩下 4 步必须用**你自己的** GitHub / npm 账号完成。

---

## 已完成（我可以做的部分）

- 包名：`@qwenwork-tools/dsh-qwenwork-models`，已移除 `private`
- `license: MIT` + `LICENSE` 文件
- `engines.dsh`、`keywords`、`exports`、`files` 齐全，无重复项
- `.gitignore` 已建，排除 node_modules / tgz / 日志
- README 合规化：使用前提、非官方声明、账号风险自负、不代登录
- 设置面板顶部已加醒目警告条（非官方 · 仅限本人账号自用）
- 96 项测试全部通过
- 打包验证：19 个文件，无测试/诊断文件混入
- 产物：`D:\youxi\_pack\qwenwork-tools-dsh-qwenwork-models-1.6.0.tgz`

---

## 你需要做的 4 步

### 第 1 步：替换占位符

`package.json` 里 3 处 `REPLACE_WITH_YOUR_GITHUB_USER` 换成你的 GitHub 用户名，
仓库名默认 `dsh-qwenwork-models`（可改，改了要三处保持一致）：

```
repository.url
homepage
bugs.url
```

### 第 2 步：确认 npm 作用域

`@qwenwork-tools` 必须是**你拥有**的 npm 作用域。
没有的话先建组织，或换成你用户名下的作用域（如 `@你的用户名/dsh-qwenwork-models`），
换了记得同步 `package.json`、`cordis.patch.yml`、`client.js` 里的模块 id。

### 第 3 步：建仓库并推送

```bash
cd D:\youxi\dsh-qwenwork-models
git init
git add .
git commit -m "feat: QwenWork models provider for DeepSeek Harness"
git branch -M main
git remote add origin https://github.com/<你>/dsh-qwenwork-models.git
git push -u origin main
```

仓库需**公开**（市场卡片、更新检测、README 抽取都依赖）。

### 第 4 步：发布并提交市场

```bash
npm login
npm publish --access public
```

验证：

```bash
npm view @qwenwork-tools/dsh-qwenwork-models
```

然后到 https://github.com/awesome-dsh-plugin/awesome-dsh-plugin 提 PR，
在列表里加一条（含包名、一句话简介、仓库链接、分类）。
**不要往 dshmarket 仓库提插件条目**——那里只是市场应用本身。

PR 描述建议主动写明：

> 非官方本地集成，复用使用者本人已登录的千问办公客户端凭证，仅供本人账号自用。
> 已在 README 与插件设置页显著标注风险与边界。

---

## 发布后建议

- 收藏 issue 关注：厂商协议变更、客户端升级导致失效
- 保留随时撤回能力（`npm unpublish` + 仓库归档）
- 若收到厂商或市场方的下架要求，配合处理

## 风险提示（已确认）

本插件的核心行为是解密千问办公客户端凭证并以其登录态访问模型服务。
这可能违反厂商服务条款、导致账号受限，并存在被认定为规避技术措施的风险。
改文案不改变该行为。发布者责任由你承担。
