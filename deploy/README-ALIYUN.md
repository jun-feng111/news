# 阿里云 ECS 部署与运维手册（售前情报站 E:\news）

> 记录时间 2026-12-27。本文件是本机私有笔记，含访问口令，不要提交到公开仓库。

## 一、服务器基本信息

| 项 | 值 |
|---|---|
| 实例 ID | `i-wz99z242g79hfllhln3c` |
| 规格 | `ecs.e-c1m1.large`（2 vCPU / 2 GiB / 3 Mbps 固定带宽 / ESSD Entry 40 GiB） |
| 地域 | 华南 1（深圳）· 可用区 E |
| 操作系统 | Ubuntu 24.04.5 LTS（内核 6.8.0-151-generic） |
| 公网 IP | `47.119.140.253`（私网 `172.22.112.1`） |
| 计费 | 99 元/年（同价续费至 2029-03-31），手动续费，到期 2027-12-27 23:59:59 |
| Swap | `/swapfile` 4 GiB（`vm.swappiness=10`） |
| 访问地址 | `http://47.119.140.253` |
| 访问账号 | `news` / 口令见本地记录（可改，见下文） |

## 二、部署结构

```
本机 E:\news                    服务器 /opt/news
├── index.html        ──上传──►  index.html        构建产物（单文件，3.92MB，gzip 后 1.25MB）
├── serve.mjs         ──上传──►  serve.mjs         静态服务 + /api/ai 代理
├── server/           ──上传──►  server/           ai-proxy.mjs（转发腾讯 TokenHub）
├── package.json      ──上传──►  package.json
└── public/           ──上传──►  public/           数据与素材，175MB / 28625 文件
```

- 服务：`systemd` 单元 `news.service`（`WorkingDirectory=/opt/news`，`/usr/bin/node serve.mjs`，`Restart=always`）
- 端口：Node 监听 `127.0.0.1:8080`（`/etc/news.env` 里的 `PORT=8080`、`HOST=127.0.0.1`），**不对公网暴露**
- 反代：Nginx `news.conf` 监听 80 → 反代 8080，开启 gzip + Basic Auth + 300s 超时
- 密钥：`/etc/news.env`（`chmod 600`，含 `TOKENHUB_API_KEY`），不在代码目录里
- 防火墙三层：阿里云安全组（22/80/443）→ 系统 `ufw`（allow 22/80/443）→ Nginx Basic Auth

## 二之二、n8n（工作流 / Agent 编排）

| 项 | 值 |
|---|---|
| 版本 | n8n 2.35.7（npm 全局安装，`/usr/lib/node_modules/n8n`） |
| 访问地址 | `http://47.119.140.253/n8n/`（同一个 Basic Auth，账号 `news`） |
| 监听 | `127.0.0.1:5678`（`/etc/n8n.env` 中 `N8N_LISTEN_ADDRESS`），不对公网裸露 |
| 数据 | SQLite，`/root/.n8n/database.sqlite`；加密密钥 `/root/.n8n/config` |
| 服务 | `n8n.service`（`Restart=always`，`Nice=10`） |
| 内存 | 启动后主进程约 345MB，任务执行子进程约 86MB |

```bash
# n8n 常用操作
systemctl status n8n
systemctl restart n8n
journalctl -u n8n 2>/dev/null | tail -n 50
n8n --version
# 备份（工作流 + 凭证）
tar -czf /root/n8n-backup-$(date +%F).tgz -C /root .n8n
```

首次打开 `/n8n/` 会让设置「Owner 账号」（邮箱 + 密码），这一步在浏览器里完成，之后就是 n8n 的可视化编排界面。

## 三、常用运维命令

```bash
# 登录（本机 PowerShell，已配免密别名）
ssh news

# 服务状态 / 日志
systemctl status news
journalctl -u news -f            # 实时看 Node 输出

# 重启 / 停止
systemctl restart news
systemctl reload nginx

# 改访问口令（只输新密码，不写在命令历史里）
htpasswd /etc/nginx/.htpasswd news && systemctl reload nginx

# 资源观察
free -h; df -h /; top -b -n1 | head -15
ss -tunlp                       # 看端口占用

# Nginx 出错时
tail -n 30 /var/log/nginx/error.log
```

## 四、更新站点（最常用）

本机执行一条命令即可（分包构建 → 增量打包 → 上传 → 远端解包 → 重启）：

```powershell
cd E:\news
.\deploy\deploy-aliyun.ps1
```

可选参数：

```powershell
.\deploy\deploy-aliyun.ps1 -SkipBuild    # 只改了后端脚本/配置，跳过前端构建
.\deploy\deploy-aliyun.ps1 -Reindex      # 更新代码并强制重建服务器全文索引
.\deploy\deploy-aliyun.ps1 -WithData     # 额外同步本机顶层 data JSON（默认不覆盖服务器采集数据）
```

新脚本特点（2026-12-27 重构后）：

- 只打包 `index.html / serve.mjs / package.json / server / scripts / src/data/feeds.json / assets`（约 **1.2MB**，旧方案 68.9MB），不再打包 175MB 的 `public/`。
- 远端**不再 `rm -rf /opt/news`**，而是覆盖解包代码并单独清空旧 `assets/`，保留服务器上的 `node_modules` 和最新采集的 `public/data`。
- SQLite 数据库放在 **`/var/lib/news/news.db`**（环境变量 `NEWS_DB_PATH`，配置在 `/etc/news.env`），不在部署目录内，重新部署永不丢库。
- 数据库索引随时可在服务器手动重建：`cd /opt/news && node scripts/build-index.mjs`（3 万篇约 90 秒，日常增量几秒）。
- 静态托管若仍需单文件版（如 GitHub Pages / Cloudflare Pages），使用 `npm run build:single`（`SINGLE_FILE=1` 才会启用 `vite-plugin-singlefile`）。

### 服务器端 SQLite 数据层与每日自动采集

- **全文库**：Node 22 内置 `node:sqlite`（无需第三方原生包），WAL 模式；FTS5 `unicode61` 配合中文双字 bigram 分词，3 万篇正文任意 1~2 字中文词毫秒级命中（实测查询 0.6ms，替代原来只搜 250 篇标题的前端 `includes`）。
- **数据 API**：`/api/data/stats`、`/api/data/articles?q=&category=&sort=&page=&size=`、`/api/data/articles/:id`、`/api/data/categories`、`/api/data/policy`、`POST /api/data/reindex`（子进程异步重建，不卡主服务）。
- **云端状态同步**：`/api/state/favorites`（收藏夹）、`/api/workspace/history`（方案历史最多 50 份，完整 `rawText` 不再截断到 24000 字）、`/api/workspace/settings`（PPT 偏好，不含 proxyBase）。前端全部带超时与本地 localStorage 回退，纯静态托管上自动降级不报错。
- **AI 网关**：`/api/ai/chat` 增加 24h 服务端结果缓存（相同提问毫秒返回、不耗 Token）、并发上限 4 信号量、429/5xx 自动重试 2 次、`/api/ai/stats` Token 用量统计、`/api/ai/cache/clear` 清缓存、`POST /api/ai/chat/stream` SSE 流式输出（前端传入 `onDelta` 自动启用，失败回退非流式）。
- **每日自动采集流水线**：`news-pipeline.timer` 每天 **06:30** 触发 `news-pipeline.service` → 执行 `scripts/server-pipeline.mjs`（RSS → 教育部 → 政策 → AI/启发式摘要 → 聚类 → 生成 JSON → 政策日报 → 刷新 SQLite 索引；单步超时保护 + 防并发锁 + 状态写 `pipeline-status.json`）。
  - 手动立即触发一次：`systemctl start --no-block news-pipeline.service`，查看日志：`journalctl -u news-pipeline.service -f`
  - 默认未设 `AI_API_KEY`（智谱 glm-4-flash 的 key），`ai-process.js` 自动走**启发式摘要、零 Token 成本**。若需 AI 精筛，可在 `/etc/news.env` 追加一行 `AI_API_KEY=你的智谱Key`（注意：这不是腾讯 TokenHub 的 Key，二者不通用）。

### 第二期新增：知识库 RAG、数据库自动备份、n8n 推送钩子

- **知识库 RAG（导航「📚 知识库」）**：
  - 数据表：`kb_docs`（文档元数据/分类/标签/字数）、`kb_chunks`（片段，`cid` 自增主键）、`kb_fts`（中文 bigram FTS5，`rowid = kb_chunks.cid`）。全部随服务启动自动 `CREATE TABLE IF NOT EXISTS`，老库升级无需重建索引。
  - 上传文件（PDF/Word/Excel/PPT/TXT/MD）在**浏览器本地用 `src/pptx/docparse.js` 提取文字**（不往服务器传二进制大文件、服务器不装解析依赖），后端 `chunkKbText` 按 850 字窗口 + 100 字重叠切分后事务入库；也支持粘贴文本、一键从站内资讯库导入主题相关文章。
  - 检索：自然语言先经 `extractKbQueryTerms` 抽取型号（如 S1）与行业热词（环卫、清扫、机器人、参数、竞品等），FTS 先走全词 AND 短语匹配（精准），不足再补 OR（召回）；`bm25(kb_fts, 4.0, 1.0)` 让标题命中权重高于正文。
  - API：`GET /api/kb/stats`、`GET|POST /api/kb/docs`、`GET|DELETE /api/kb/docs/:id`、`GET /api/kb/search`、`POST /api/kb/context`、`POST /api/kb/import-articles`。纯静态部署时页面提示未连接，不影响其它页面。
  - **方案工坊联动**：`src/pptx/aideck.js` 的 `aiGenerateOutline` 自动用项目领域/项目名/作业范围/核心需求检索知识库，把资料注入提示词并要求引用数据时标注来源（`（据：文档标题）`），返回 `kbSources`；大纲生成后界面出现绿色「📚 参考知识库 N 份资料」徽标。开关位于方案工坊「生成设置」→「引用知识库资料」（默认开启）。
- **SQLite 数据库自动备份**：
  - 脚本：`scripts/backup-db.mjs`（`npm run backup`）。用 SQLite 官方 `VACUUM INTO` 生成一致性快照（合并 WAL，不锁死线上读写），再用 `node:zlib` 流式 gzip 压缩（内存占用 <50MB），存入 `/var/lib/news/backups/news-YYYYMMDD-HHmmss.db.gz`，**只保留最近 4 份**（`--keep=N` 可调）。
  - 自动执行：每日流水线 `server-pipeline.mjs` 在采集和索引结束后自动执行（在 `/etc/news.env` 设 `RUN_DB_BACKUP=0` 可关闭）；结果写入 `pipeline-status.json` 的 `backup` 字段。实测 554MB 库压缩为 **227.4MB**，耗时约 **44 秒**。
  - 手动备份：「设置」页 →「立即备份数据库」按钮（或 `POST /api/data/backup` 子进程异步执行，主服务不阻塞）；设置页显示最近备份时间与体积。
  - 灾难恢复：`systemctl stop news` → `gunzip -c /var/lib/news/backups/news-xxx.db.gz > /var/lib/news/news.db.new` → 备份当前 `news.db` 后用 `mv` 原子替换（含清理旧 `-wal/-shm`）→ `chown root:root` → `systemctl start news`。
- **n8n 消息推送钩子（可选）**：流水线跑完后若 `/etc/news.env` 配置了 `N8N_WEBHOOK_URL`，会自动 POST JSON 摘要（成功状态、耗时、失败步骤、最新文章日期、备份结果等，10 秒超时，失败不影响流水线）。
  - 启用步骤：打开 `http://47.119.140.253/n8n/` → 新建工作流 → 添加 **Webhook** 触发节点 → Path 填 `news-daily` → 后面接企业微信/飞书/邮件通知节点 → 保存并点击右上角 **Activate** 激活 → 服务器 `/etc/news.env` 追加一行 `N8N_WEBHOOK_URL=http://127.0.0.1:5678/n8n/webhook/news-daily`（内网回环直连 5678 绕过 Nginx Basic Auth；前缀 `/n8n/` 对应 n8n 的 `N8N_PATH`）→ `systemctl daemon-reload` 无需，仅重启流水线服务/下次定时生效（可 `systemctl restart news-pipeline.service` 或等次日 06:30 自动跑）。


## 五、已经踩过的坑（下次照方抓药）

1. **`sshd` 只允许密钥登录** —— 阿里云镜像默认关闭密码登录，`scp` 输密码会 `Permission denied (publickey)`。解法：本机 `~/.ssh/id_ed25519_aliyun` 公钥追加进服务器 `/root/.ssh/authorized_keys`。
2. **生成密钥时口令写成了字面 `""`** —— `ssh-keygen -N '""'` 会把两个引号当成密码，导致免密登录失败。解法：`ssh-keygen -p -f <key> -P '""' -N ''` 清空口令。
3. **安全组只放行 22，80 公网超时** —— 控制台 → 安全组 → 入方向 → 快速添加规则 → 勾 `Web HTTP/HTTPS 流量访问`。
4. **`.htpasswd` 权限 640 且属组 root → 带密码访问 500** —— Nginx worker 以 `www-data` 运行，读不到文件。解法：`chown root:www-data /etc/nginx/.htpasswd`。
5. **Workbench 终端粘贴** —— `Ctrl + Shift + V`；命令太长一次粘贴容易截断，分块粘更稳。
6. **`npm install -g n8n` 在 2GiB 机器上 OOM** —— 依赖树太大（25 万+ 文件），默认堆到 869MB 就崩（`JavaScript heap out of memory`）。解法：`node --max-old-space-size=1450 /usr/lib/node_modules/npm/bin/npm-cli.js install -g n8n`，配合 4G Swap。
7. **服务器连不上 `github.com`（10s 超时），但 npmmirror 只有 0.15s** —— `prebuild-install` 去 GitHub 拉二进制包必然挂。解法：写 `~/.npmrc` 换 `registry=https://registry.npmmirror.com` 并加 `build_from_source=true`，让原生模块本地编译。
8. **`sqlite3` 原生模块没编出来 → n8n 启动报 `SQLite package has not been found installed`** —— 解法：`cd /usr/lib/node_modules/n8n && npm_config_build_from_source=true npm rebuild sqlite3`（约 3 分钟，产出 `build/Release/node_sqlite3.node`）。
9. **本机通过 `ssh ... "bash -s"` 传脚本会带上 CRLF**，远端报 `tail: invalid number of lines: '40\r'` —— 解法：`ssh news "tr -d '\r' | bash -s"`。
10. **n8n 默认监听 `0.0.0.0:5678`** —— 必须显式设 `N8N_LISTEN_ADDRESS=127.0.0.1`（`N8N_HOST` 只管生成出来的 URL，不管绑定地址）。
11. **FTS5 trigram 对 2.8 万篇中文长正文建索引卡死** —— 两层坑：① trigram 只支持 ≥3 字词，且把长正文逐字切三重叠词条；② 循环里 `DELETE FROM fts WHERE id = ?` 对未索引文本列删除会全表扫描，造成 **O(N²)**。解法：改用 **中文 bigram 分词 + `unicode61` + 整数 rowid 先删后插**，3 万篇建库从「5 分钟未跑完（且索引膨胀）」降到 **40~90 秒**，检索 **0.6~3ms**。
12. **`vite build` 卡在打包后阶段数分钟** —— `public/` 有 2.86 万个 JSON，默认 `copyPublicDir: true` 每次复制 + `emptyOutDir` 删除几万个小文件极慢。解法：`copyPublicDir: false`，`serve.mjs` 直接读取 `public/`；构建只需 13 秒。
13. **Windows PowerShell 5.1 跑无 BOM 的 UTF-8 `.ps1` 中文乱码报错** —— 脚本含中文时保存为 **UTF-8 with BOM**（pwsh 7 与 Windows PowerShell 5.1 均兼容）。
14. **`vite-plugin-singlefile` 让所有 `import()` 懒加载失效** —— 所有页面 + pdfjs worker 字符串（1.7MB）全塞进 3.92MB 单 HTML。解法：默认关闭单文件（`SINGLE_FILE=1` 才开），拆 `vendor-element`/`vendor-vue`，只全局注册 3 个常用图标；首屏 HTML 从 **3.92MB 降到 0.8KB**，首屏 gzip 传输从 **~1.25MB 降到 ~419KB**。
15. **旧 `serve.mjs` 白名单写了 `/assets/` 但路径强校验 `startsWith(ROOT/public)`** —— 导致 `/assets/*` 全部 404，且所有文件 `no-cache` 无 ETag。解法：显式映射 `/assets/` → `ROOT/assets` 与 `/public/` → `ROOT/public`，`/assets/` 设 7 天 immutable，加 ETag 304 与 gzip（单文件 30MB 内存缓存上限），屏蔽 `*.bak.json` 和 `processed-articles.json` 公开下载（原先 public 下有 46MB 中间产物/备份可被直接下载）。
16. **全文检索命中 ≠ 标题主题相关**：`searchArticles` 用 FTS5 匹配**正文全文**，一篇讲「以旧换新」的长文只要正文里出现过「清扫机器人」也会命中。做「按主题一键导入知识库」时不能拿正文命中硬凑数，应先用 `searchArticlesByTopic` 查**标题/摘要**包含核心关键词的文章。另外 PowerShell 手写中文 `%E6...` 编码易出错，用 `[uri]::EscapeDataString()`。
17. **知识库 FTS 删除顺序与动态 import**：`kb_fts` 关联 `kb_chunks.cid` 时，`DELETE FROM kb_fts WHERE rowid IN (SELECT cid FROM kb_chunks WHERE doc_id=?)` 必须在 `DELETE FROM kb_chunks` **之前**执行，否则子查询为空删不掉 FTS 行。Windows 下 ESM 动态 `import('E:\\...')` 报 `ERR_UNSUPPORTED_ESM_URL_SCHEME`，需用 `pathToFileURL(p).href`。
18. **Playwright 测本站不要等 `networkidle`**：页面存在外部资源/长请求导致 30s 超时，改用 `waitUntil: 'domcontentloaded'` + `waitForSelector` 或 `waitForFunction`（等大纲按钮 `!disabled` 再点击，因为示例载入后会先自动跑 AI 需求梳理占用 `aiBusy`）。


## 六、可写进简历的运维要点

- 独立完成阿里云 ECS（Ubuntu 24.04）从零交付：系统初始化 → Swap/内核参数 → 防火墙双层策略 → Node 运行时 → systemd 守护进程 → Nginx 反向代理与 gzip → Basic Auth 鉴权 → 密钥登录加固（禁用密码登录）→ 故障定位（读 nginx error.log 定位权限问题）。
- 设计「构建在本地、运行在云端」的分层架构：浏览器承担 PDF/PPTX 重计算，服务器只做静态托管与 AI 文本转发，2 GiB 内存实例稳定承载 175 MB 站点数据。
- 自动化交付：`deploy-aliyun.ps1` 一键完成打包、传输、解包、服务重启，发布耗时从手工多步压缩到单命令。
- 在同一台 2GiB 实例上共部署静态站 + n8n 工作流平台，通过端口隔离（对内 8080/5678，对外仅 80 反代）、Nginx 路径分流与内存/堆参数调优，在低配环境下跑通「站点 + Agent 编排」双服务。
- **后端从纯静态升级为「Node 服务 + SQLite（node:sqlite WAL）全文数据库」**：设计中文 bigram 分词 + FTS5 倒排索引，将全文库规模从 250 篇扩展到 3 万篇，全文检索延迟 1~6ms；将用户收藏、方案历史、PPT 配置从 localStorage 迁移到服务端 KV/关系表并保留本地回退，实现多端云同步。
- **AI 网关工程化**：基于 SQLite 实现 LLM 响应缓存（24h TTL，命中免 Token）、并发信号量限流（上限 4）、429/5xx 指数退避重试、Token 用量与命中率统计看板、SSE 流式输出接口。
- **前端性能重构**：用路由级代码分割替代 `vite-plugin-singlefile`，按 vendor 拆分并关闭 `public` 全量拷贝，首屏 HTML 3.92MB → 0.8KB、首屏传输 ~1.25MB → 419KB；服务端支持 ETag 304、gzip、分级 Cache-Control 与敏感中间产物访问拦截。
- **数据生产自动化**：通过 systemd `timer + oneshot service` 在服务器每日定时执行采集流水线（带文件锁、单步超时与失败容错、子进程内存上限 `--max-old-space-size`），跑完自动增量刷新 SQLite 索引；将数据新鲜度从手动周级更新变为每日自动更新。
- **RAG 知识库与数据安全**：基于 SQLite 设计「文档—片段—中文 bigram FTS 倒排」三层知识库模型，实现前端本地解析多格式文档 + 服务端滑窗切分 + 自然语言热词抽取与 AND/OR 两阶段召回 + bm25 字段权重；打通 LLM 流式问答引用溯源与 PPT 大纲生成自动引用内部资料；设计基于 `VACUUM INTO` + 流式 gzip 的在线一致性备份机制（保留最近 4 份）与 n8n Webhook 消息推送钩子。
