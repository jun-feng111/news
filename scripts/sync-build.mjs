// 构建并同步产物到根目录供 serve.mjs 直接托管
// 默认：分包构建（index.html + assets/*.js|css），路由懒加载生效，pdfjs/pptxgenjs 只在进入方案工坊时加载
// --single：单文件模式（用于 GitHub Pages / Cloudflare Pages 等静态托管）

import fs from 'node:fs'
import path from 'node:path'
import { build } from 'vite'

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const single = process.argv.includes('--single')
if (single) process.env.SINGLE_FILE = '1'

async function main() {
  await build({ root })
  const outHtml = path.join(root, 'dist', 'src', 'entry.html')
  if (!fs.existsSync(outHtml)) throw new Error('未找到构建产物 dist/src/entry.html')

  const rootIndex = path.join(root, 'index.html')
  // 首次覆盖旧单文件前留一份备份（只留一次，不重复覆盖好备份）
  const bakFile = path.join(root, '.data', 'index.singlefile.bak.html')
  if (!fs.existsSync(bakFile) && fs.existsSync(rootIndex)) {
    fs.mkdirSync(path.dirname(bakFile), { recursive: true })
    fs.copyFileSync(rootIndex, bakFile)
  }
  fs.copyFileSync(outHtml, rootIndex)

  const outAssets = path.join(root, 'dist', 'assets')
  const rootAssets = path.join(root, 'assets')
  if (!single && fs.existsSync(outAssets)) {
    fs.rmSync(rootAssets, { recursive: true, force: true })
    fs.cpSync(outAssets, rootAssets, { recursive: true })
  } else if (single && fs.existsSync(rootAssets)) {
    // 单文件模式下清理旧分包，避免混淆
    fs.rmSync(rootAssets, { recursive: true, force: true })
  }

  const kb = (f) => fs.existsSync(f) ? (fs.statSync(f).size / 1024).toFixed(1) + ' KB' : '0'
  console.log(`[sync-build] 完成（${single ? '单文件' : '分包'}模式）：index.html = ${kb(rootIndex)}`)
}

main().catch(e => { console.error(e); process.exit(1) })
