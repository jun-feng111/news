// 服务器每日情报采集流水线（由 systemd timer 每日调用，也可手动 npm run pipeline）
// 设计原则：单步超时 + 单源失败不影响后续生成与索引 + 防并发锁 + 跑完自动增量刷新 SQLite 全文索引
// AI 打分：设置 AI_API_KEY（智谱免费 glm-4-flash）时启用 AI 摘要；未设置时 ai-process.js 自动走启发式摘要，零 Token 成本

import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolveDbFile } from '../server/db.mjs'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const lockFile = path.join(path.dirname(resolveDbFile(rootDir)), 'pipeline.lock')
const statusFile = path.join(path.dirname(resolveDbFile(rootDir)), 'pipeline-status.json')

function isLocked() {
  if (!fs.existsSync(lockFile)) return false
  try {
    const pid = Number(fs.readFileSync(lockFile, 'utf8').trim())
    if (pid && pid !== process.pid) {
      try { process.kill(pid, 0); return true } catch { return false }
    }
    return false
  } catch { return false }
}

function runStep(script, timeoutMs) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    const file = path.join(rootDir, 'scripts', script)
    if (!fs.existsSync(file)) {
      console.log(`[pipeline] 跳过（不存在）: ${script}`)
      return resolve({ script, ok: true, skipped: true, ms: 0 })
    }
    console.log(`[pipeline] ▶ 开始 ${script}`)
    const child = spawn(process.execPath, ['--max-old-space-size=768', file], {
      cwd: rootDir,
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=768' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let outTail = ''
    let timedOut = false
    child.stdout.on('data', d => { const s = d.toString(); outTail = (outTail + s).slice(-600); process.stdout.write(s) })
    child.stderr.on('data', d => { const s = d.toString(); outTail = (outTail + s).slice(-600); process.stderr.write(s) })
    const timer = setTimeout(() => {
      timedOut = true
      try { child.kill('SIGKILL') } catch {}
    }, timeoutMs)
    child.on('close', code => {
      clearTimeout(timer)
      const ms = Date.now() - t0
      const ok = code === 0 && !timedOut
      console.log(`[pipeline] ${ok ? '✔' : '✘'} ${script} ${ok ? '完成' : (timedOut ? '超时被终止' : '退出码 ' + code)}（${(ms / 1000).toFixed(0)}s）`)
      resolve({ script, ok, ms, timeout: timedOut, tail: outTail.slice(-300) })
    })
  })
}

async function main() {
  if (isLocked()) {
    console.log('[pipeline] 已有流水线在运行，本次退出')
    return
  }
  fs.mkdirSync(path.dirname(lockFile), { recursive: true })
  fs.writeFileSync(lockFile, String(process.pid))
  const startedAt = new Date().toISOString()
  const t0 = Date.now()
  const steps = [
    ['collect-rss.js', 180000],
    ['collect-moe-policy.js', 180000],
    ['collect-policy.js', 240000],
    ['ai-process.js', process.env.AI_API_KEY ? 20 * 60 * 1000 : 120000],
    ['cluster.js', 60000],
    ['generate-json.js', 180000],
  ]
  if (process.env.RUN_POLICY_DAILY !== '0') steps.push(['collect-policy-daily.js', 300000])
  steps.push(['derive-lite.js', 30000])

  const results = []
  try {
    for (const [s, t] of steps) {
      results.push(await runStep(s, t))
    }
  } finally {
    // 无论中间步骤成败，最后一定重建全文索引，把新采集到的文章同步进搜索库
    results.push(await runStep('build-index.mjs', 180000))
    try { fs.unlinkSync(lockFile) } catch {}
  }
  const durationSec = Math.round((Date.now() - t0) / 1000)
  const okCount = results.filter(r => r.ok).length
  const status = {
    startedAt,
    finishedAt: new Date().toISOString(),
    durationSec,
    success: okCount === results.length,
    okCount,
    totalSteps: results.length,
    failedSteps: results.filter(r => !r.ok).map(r => r.script),
  }

  // 采集与索引完成后自动做一份 SQLite 一致性备份（失败不影响采集成功状态，但会写入 backup 字段告警）
  if (process.env.RUN_DB_BACKUP !== '0') {
    const b = await runStep('backup-db.mjs', 240000)
    let info = null
    try {
      const m = b.tail.match(/\{"ok":true,"file":[^\n]+\}/)
      if (m) info = JSON.parse(m[0])
    } catch {}
    status.backup = {
      ok: b.ok,
      ms: b.ms,
      sizeMB: info?.sizeMB || 0,
      file: info?.name || '',
      error: b.ok ? '' : (b.tail || '数据库备份失败').slice(-200),
    }
  }

  status.finishedAt = new Date().toISOString()
  fs.writeFileSync(statusFile, JSON.stringify(status, null, 2))
  console.log('[pipeline] 汇总:', JSON.stringify(status))

  // 可选 n8n 消息推送钩子：在 /etc/news.env 中配置 N8N_WEBHOOK_URL 后自动推送每日运行摘要（失败静默不阻塞）
  const webhook = String(process.env.N8N_WEBHOOK_URL || '').trim()
  if (/^https?:\/\//i.test(webhook)) {
    try {
      const resp = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'news.daily_pipeline',
          source: 'news-aliyun',
          ...status,
          pipelineUrl: 'http://47.119.140.253/',
          n8nUrl: 'http://47.119.140.253/n8n/',
        }),
        signal: AbortSignal.timeout(10000),
      })
      console.log(`[pipeline] n8n Webhook 推送完成：HTTP ${resp.status}`)
    } catch (e) {
      console.warn('[pipeline] n8n Webhook 推送失败（已忽略，不影响流水线）：', e?.message || e)
    }
  }
}

main()
