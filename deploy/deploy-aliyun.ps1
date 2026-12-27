# 一键增量部署 E:\news 到阿里云 ECS（47.119.140.253 / ssh 别名：news）
# 用法（在 E:\news 目录的 PowerShell 里执行）：
#   .\deploy\deploy-aliyun.ps1                 # 日常更新：构建分包 + 增量同步代码与 assets（约 4MB），保留服务器数据与数据库
#   .\deploy\deploy-aliyun.ps1 -Reindex        # 更新并强制在服务器上重建一次全文索引
#   .\deploy\deploy-aliyun.ps1 -SkipBuild      # 跳过本地 npm run build:server（仅上传已构建好的文件）
#   .\deploy\deploy-aliyun.ps1 -WithData       # 额外把本机 public/data 顶层 JSON 同步到服务器（默认不动服务器数据）
param(
  [switch]$SkipBuild,
  [switch]$WithData,
  [switch]$Reindex
)

$ErrorActionPreference = 'Stop'
$root   = Split-Path -Parent $PSScriptRoot
$tgz    = Join-Path $env:TEMP 'news-web.tgz'
$stage  = Join-Path $env:TEMP 'news-deploy-stage'
$remote = 'news'
$appDir = '/opt/news'

Set-Location $root

if (-not $SkipBuild) {
  Write-Host "[0/5] 本地分包构建 npm run build:server ..." -ForegroundColor Cyan
  npm run build:server
  if ($LASTEXITCODE -ne 0) { throw "本地构建失败（退出码 $LASTEXITCODE）" }
}

Write-Host "[1/5] 组装增量部署包（只含代码/脚本/assets，不打包 175MB public/data）..." -ForegroundColor Cyan
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $stage 'src\data') -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $stage 'public\data') -Force | Out-Null

Copy-Item index.html, serve.mjs, package.json $stage -Force
Copy-Item server $stage -Recurse -Force
Copy-Item scripts $stage -Recurse -Force
Copy-Item assets $stage -Recurse -Force
Copy-Item src\data\feeds.json (Join-Path $stage 'src\data\feeds.json') -Force
# 清理脚本目录里的本地临时测试脚本，不上服务器
Get-ChildItem (Join-Path $stage 'scripts') -Filter '_test-*' -ErrorAction SilentlyContinue | Remove-Item -Force
if ($WithData) {
  Get-ChildItem public\data -Filter '*.json' | Where-Object { $_.Name -notlike '*.bak.json' -and $_.Name -ne 'processed-articles.json' -and $_.Name -ne 'raw-articles.json' } | Copy-Item -Destination (Join-Path $stage 'public\data') -Force
}

if (Test-Path $tgz) { Remove-Item $tgz -Force }
tar -czf $tgz -C $stage .
if ($LASTEXITCODE -ne 0) { throw "tar 打包失败（退出码 $LASTEXITCODE）" }
$mb = [math]::Round((Get-Item $tgz).Length / 1MB, 2)
Write-Host "      包大小：${mb}MB（旧方案 68.9MB）"

Write-Host "[2/5] 上传增量包到 ${remote}:/opt/ ..." -ForegroundColor Cyan
scp -q -o BatchMode=yes $tgz "${remote}:/opt/news-web.tgz"
if ($LASTEXITCODE -ne 0) { throw "scp 上传失败（退出码 $LASTEXITCODE）" }

Write-Host "[3/5] 远端解包（保留 node_modules 与 public/data，不做 rm -rf）..." -ForegroundColor Cyan
$reindexFlag = if ($Reindex) { '1' } else { '0' }
$remoteScript = @'
set -e
cd /opt/news
rm -rf /opt/news/assets
tar -xzf /opt/news-web.tgz -C /opt/news
rm -f /opt/news-web.tgz

mkdir -p /var/lib/news
if ! grep -q '^NEWS_DB_PATH=' /etc/news.env; then
  echo 'NEWS_DB_PATH=/var/lib/news/news.db' >> /etc/news.env
fi

# 安装纯 JS 运行依赖（jsdom / @mozilla/readability 供正文提取使用；日常采集流水线零外部依赖）
if [ ! -d node_modules/jsdom ]; then
  npm install --omit=dev --no-audit --no-fund >/tmp/news-npm.log 2>&1 || tail -n 20 /tmp/news-npm.log
fi

cat > /etc/systemd/system/news-pipeline.service <<'UNITEOF'
[Unit]
Description=News Intelligence Daily Collection Pipeline
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=/opt/news
EnvironmentFile=/etc/news.env
Environment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
ExecStart=/usr/bin/node --max-old-space-size=1024 scripts/server-pipeline.mjs
TimeoutStartSec=1800
UNITEOF

cat > /etc/systemd/system/news-pipeline.timer <<'TIMEOF'
[Unit]
Description=Run news intelligence pipeline daily at 06:30

[Timer]
OnCalendar=*-*-* 06:30:00
Persistent=true
RandomizedDelaySec=120

[Install]
WantedBy=timers.target
TIMEOF

systemctl daemon-reload
systemctl enable --now news-pipeline.timer
systemctl restart news
'@
$remoteScript = $remoteScript + "`nREINDEX_FLAG='$reindexFlag'`n" + @'
if [ ! -f /var/lib/news/news.db ] || [ "$REINDEX_FLAG" = "1" ]; then
  echo "[server] 构建 SQLite 全文索引（首次约 1 分钟）..."
  cd /opt/news && NEWS_DB_PATH=/var/lib/news/news.db node --max-old-space-size=1024 scripts/build-index.mjs
  systemctl restart news
fi
sleep 2
systemctl is-active news
systemctl list-timers news-pipeline.timer --no-pager | head -n 3
curl -s http://127.0.0.1:8080/api/data/stats
echo
'@
$remoteScript | ssh -o BatchMode=yes $remote "tr -d '\r' | bash -s"
if ($LASTEXITCODE -ne 0) { throw "远端部署失败（退出码 $LASTEXITCODE）" }

Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
Write-Host "[4/5] 完成 → http://47.119.140.253" -ForegroundColor Green
Write-Host "      定时采集：每天 06:30 自动运行（systemctl start news-pipeline.service 可立即手动触发）" -ForegroundColor Green
