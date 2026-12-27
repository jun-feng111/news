#!/usr/bin/env node
/**
 * SQLite 数据库一致性在线备份：
 *   1) 用 SQLite 官方 VACUUM INTO 生成独立一致性快照（自动合并 WAL，不锁死线上读写）
 *   2) 流式 gzip 压缩到 <DB目录>/backups/news-YYYYMMDD-HHmmss.db.gz（内存占用 <50MB）
 *   3) 仅保留最近 keep 份（默认 4 份，可用 --keep=6 调整），清理过期备份与残留临时文件
 * 运行方式：node scripts/backup-db.mjs [--keep=4]
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { resolveDbFile } from '../server/db.mjs'

const __filename = fileURLToPath(import.meta.url)
const rootDir = path.resolve(path.dirname(__filename), '..')

function stamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

export async function runBackup({ root = rootDir, keep = 4 } = {}) {
  const t0 = Date.now()
  const dbFile = resolveDbFile(root)
  if (!fs.existsSync(dbFile)) throw new Error(`数据库文件不存在：${dbFile}`)
  const dir = path.join(path.dirname(dbFile), 'backups')
  fs.mkdirSync(dir, { recursive: true })

  // 清理 1 小时前异常中断留下的临时文件
  const now = Date.now()
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('tmp-')) {
      const p = path.join(dir, name)
      try { if (now - fs.statSync(p).mtimeMs > 3600 * 1000) fs.unlinkSync(p) } catch {}
    }
  }

  const base = `news-${stamp()}`
  const tmpDb = path.join(dir, `tmp-${process.pid}-${base}.db`)
  const tmpGz = `${tmpDb}.gz`
  const finalGz = path.join(dir, `${base}.db.gz`)

  const src = new DatabaseSync(dbFile)
  try {
    src.exec(`VACUUM INTO '${tmpDb.replace(/'/g, "''")}'`)
  } finally {
    src.close()
  }

  await pipeline(fs.createReadStream(tmpDb), zlib.createGzip({ level: 6 }), fs.createWriteStream(tmpGz))
  fs.renameSync(tmpGz, finalGz)
  try { fs.unlinkSync(tmpDb) } catch {}

  // 只保留最新 keep 份
  const all = fs.readdirSync(dir)
    .filter(n => n.endsWith('.db.gz'))
    .map(n => ({ name: n, path: path.join(dir, n), mtime: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
  let pruned = 0
  for (const old of all.slice(Math.max(1, keep))) {
    try { fs.unlinkSync(old.path); pruned++ } catch {}
  }

  const sizeMB = Math.round(fs.statSync(finalGz).size / 1048576 * 10) / 10
  return {
    ok: true,
    file: finalGz,
    name: path.basename(finalGz),
    sizeMB,
    pruned,
    kept: Math.min(all.length - pruned, Math.max(1, keep)),
    durationSec: Math.round((Date.now() - t0) / 100) / 10,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const keepArg = process.argv.find(a => a.startsWith('--keep='))
  const keep = keepArg ? Number(keepArg.split('=')[1]) || 4 : 4
  runBackup({ root: rootDir, keep })
    .then((r) => {
      console.log(`[backup] 备份完成：${r.name}（${r.sizeMB}MB），耗时 ${r.durationSec}s，清理旧备份 ${r.pruned} 份，当前保留 ${r.kept} 份`)
      console.log(JSON.stringify(r))
    })
    .catch((e) => {
      console.error('[backup] 备份失败：', e?.message || e)
      process.exit(1)
    })
}
