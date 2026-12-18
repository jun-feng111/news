# AI 辅助（腾讯云 TokenHub）配置说明

方案工坊的「文档智能生成」支持用腾讯云 TokenHub 的大模型来梳理需求、生成逐页 PPT 大纲。
模型调用需要经过一个很小的代理（TokenHub 网关不支持浏览器跨域直连），本项目已内置两种用法：

## 一、本地使用（已配好，无需额外操作）

1. 确认 API Key 已写入以下任一位置（任选其一）：
   - `E:\news\.workbuddy\tencent-key.txt`（仅本机，已被 .gitignore 忽略）
   - `E:\news\.env` 里的 `TOKENHUB_API_KEY=sk-xxx`
   - 系统环境变量 `TOKENHUB_API_KEY`
2. 启动带代理的本地站点：

   ```powershell
   cd E:\news
   node serve.mjs
   # 或者 npm run serve
   ```

3. 打开 http://127.0.0.1:3220/#/proposal ，在「文档智能生成」顶部会显示 `AI 辅助 · 已连接`。
   导入需求文档后会自动完成 **AI 梳理需求 → AI 生成大纲**，再导出 PPT。
   如果不用 AI，仍可点击「改用本地模板大纲」走纯规则生成。

> 注意：普通的 `python -m http.server` 没有 `/api/ai` 代理，页面会提示“未检测到 AI 代理服务”。

## 二、线上站点（GitHub Pages）也想用 AI（可选）

GitHub Pages 只能托管静态文件，需要一个托管代理。推荐 Cloudflare Workers（免费额度足够个人使用）：

1. 登录 Cloudflare 控制台 → Workers & Pages → 创建 Worker，把 `deploy/cloudflare-worker-ai-proxy.js` 的内容完整粘贴进去并部署。
2. 在 Worker 的 **Settings → Variables and Secrets** 添加：
   - `TOKENHUB_API_KEY`：你的 TokenHub API Key（选 Secret 加密保存）
   - `ALLOWED_ORIGINS`：`https://jun-feng111.github.io`（允许访问的站点来源，可逗号分隔多个）
3. 部署后得到形如 `https://xxx.workers.dev` 的地址。
4. 打开线上站点 → 方案工坊 → 文档智能生成 → 顶部「AI 设置」→ 填入该地址并保存。
   页面会检测连接状态，连接成功即可正常使用。

安全提示：不要把 API Key 写进 `src/` 或 `index.html`（会随仓库公开）。Worker 里用 Secret 保存 Key，Key 不会下发到浏览器。
