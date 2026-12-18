// 配图与地图素材处理：图片压缩、自动分类标签、Canvas 绘制点位示意图

export const IMAGE_TAGS = ['项目现场', '产品设备', '点位地图', '案例资质', '封面', '其他']

const TAG_KEYWORDS = [
  { tag: '点位地图', words: ['地图', 'map', '点位', '测线', '路线', '规划图', '卫星', '航拍', '总览', 'gis', '布局'] },
  { tag: '产品设备', words: ['产品', 'product', '设备', '机器人', '清扫车', '净界', 's5', 's6', '智赛拉', '车', '主机', '充电'] },
  { tag: '案例资质', words: ['案例', '资质', '证书', '荣誉', '专利', 'logo', '奖', '牌照', 'partner', '客户'] },
  { tag: '项目现场', words: ['现场', '实拍', 'site', '街道', '道路', '公园', '园区', '广场', '作业', '勘察', '踏勘', '照片', 'img', 'image', 'photo'] },
  { tag: '封面', words: ['封面', 'cover', 'banner', '首图'] },
]

export function autoTagImage(name = '') {
  const s = String(name).toLowerCase()
  for (const r of TAG_KEYWORDS) {
    if (r.words.some((w) => s.includes(w))) return r.tag
  }
  return '其他'
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('图片读取失败'))
    fr.readAsDataURL(file)
  })
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}

/** 压缩图片：最长边限制到 maxSide，统一转 JPEG，降低 PPT 体积 */
export async function compressImage(dataUrl, { maxSide = 1280, quality = 0.82 } = {}) {
  try {
    const img = await loadImage(dataUrl)
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height))
    const w = Math.max(1, Math.round((img.naturalWidth || img.width) * scale))
    const h = Math.max(1, Math.round((img.naturalHeight || img.height) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const out = canvas.toDataURL('image/jpeg', quality)
    return out.length < dataUrl.length ? out : dataUrl
  } catch {
    return dataUrl
  }
}

export async function imageSize(dataUrl) {
  try {
    const img = await loadImage(dataUrl)
    return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height }
  } catch {
    return { w: 4, h: 3 }
  }
}

// 示意路线（归一化坐标，避开左上角标题区）
const ROUTE = [
  [0.12, 0.66],
  [0.28, 0.76],
  [0.45, 0.58],
  [0.63, 0.72],
  [0.82, 0.52],
  [0.9, 0.66],
]

function sampleAlongRoute(n) {
  if (n <= 0) return []
  if (n === 1) return [{ x: 0.46, y: 0.64 }]
  const segs = []
  let total = 0
  for (let i = 0; i < ROUTE.length - 1; i++) {
    const [x1, y1] = ROUTE[i]
    const [x2, y2] = ROUTE[i + 1]
    const len = Math.hypot(x2 - x1, y2 - y1)
    segs.push({ x1, y1, x2, y2, len })
    total += len
  }
  const out = []
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1)
    let acc = 0
    for (const s of segs) {
      if (target <= acc + s.len + 1e-6) {
        const t = s.len ? (target - acc) / s.len : 0
        out.push({ x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t })
        break
      }
      acc += s.len
    }
  }
  return out
}

export function layoutMapPoints(names = []) {
  const list = names.map((s) => String(s).trim()).filter(Boolean).slice(0, 8)
  const pos = sampleAlongRoute(list.length)
  return list.map((name, i) => ({ no: i + 1, name, x: pos[i]?.x ?? 0.5, y: pos[i]?.y ?? 0.55 }))
}

function drawRoad(ctx, pts, width, color, edge) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const stroke = (w, c) => {
    ctx.beginPath()
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.lineWidth = w
    ctx.strokeStyle = c
    ctx.stroke()
  }
  stroke(width + 6, edge)
  stroke(width, color)
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
  const chars = [...String(text)]
  const lines = []
  let cur = ''
  for (const ch of chars) {
    if (cur && ctx.measureText(cur + ch).width > maxWidth) {
      lines.push(cur)
      cur = ch
    } else {
      cur += ch
    }
  }
  if (cur) lines.push(cur)
  const show = lines.slice(0, maxLines)
  if (lines.length > maxLines) {
    const last = [...show[maxLines - 1]]
    while (last.length && ctx.measureText(`${last.join('')}…`).width > maxWidth) last.pop()
    show[maxLines - 1] = `${last.join('')}…`
  }
  show.forEach((l, i) => ctx.fillText(l, x, y + i * lineHeight))
  return show.length
}

/**
 * 生成一张“点位与作业路线示意图”（纯 Canvas，无需联网地图）
 * @param {{ title?: string, subtitle?: string, points: string[], routeNote?: string, width?: number, height?: number }} opts
 */
export function buildSchematicMap(opts = {}) {
  if (typeof document === 'undefined') return ''
  const W = opts.width || 1600
  const H = opts.height || 1000
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif'
  const NAVY = '#0A1B33'
  const PRIMARY = '#0B5FA5'
  const SKY = '#00A9E8'
  const MUTED = '#7F8FA5'

  // 底色
  ctx.fillStyle = '#EEF4FA'
  ctx.fillRect(0, 0, W, H)

  // 街区色块
  const blocks = [
    [60, 150, 250, 210, '#E3EDF6'],
    [480, 150, 360, 200, '#E3EDF6'],
    [1000, 150, 300, 180, '#DDEFE2'],
    [1320, 440, 240, 230, '#E3EDF6'],
    [620, 610, 300, 240, '#E9F2FA'],
    [180, 760, 340, 180, '#DDEFE2'],
  ]
  blocks.forEach(([x, y, w, h, c]) => {
    roundRect(ctx, x, y, w, h, 26)
    ctx.fillStyle = c
    ctx.fill()
  })

  // 水系
  ctx.beginPath()
  ctx.moveTo(60, 930)
  ctx.bezierCurveTo(420, 840, 700, 960, 1540, 820)
  ctx.lineWidth = 64
  ctx.strokeStyle = '#CFE5F7'
  ctx.stroke()

  // 道路网
  const roadEdge = '#D3E0EE'
  const roadFill = '#FFFFFF'
  const roads = [
    [[70, 400], [1540, 390]],
    [[75, 660], [1545, 672]],
    [[330, 140], [322, 930]],
    [[760, 140], [768, 930]],
    [[1180, 140], [1168, 930]],
    [[60, 905], [520, 470], [980, 640], [1550, 285]],
  ]
  for (const r of roads) drawRoad(ctx, r, 46, roadFill, roadEdge)
  // 次干道
  const minor = [
    [[330, 520], [760, 520]],
    [[760, 300], [1180, 300]],
    [[1180, 760], [1540, 760]],
  ]
  for (const r of minor) drawRoad(ctx, r, 24, '#F7FAFD', roadEdge)
  // 道路中线
  ctx.setLineDash([22, 20])
  ctx.lineWidth = 4
  ctx.strokeStyle = '#DCE8F4'
  for (const r of roads.slice(0, 5)) {
    ctx.beginPath()
    r.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    ctx.stroke()
  }
  ctx.setLineDash([])

  // 点位（按路线均匀分布）
  const pts = layoutMapPoints(opts.points || [])
  const px = (p) => p.x * W
  const py = (p) => p.y * H

  // 作业路线
  if (pts.length > 1) {
    ctx.save()
    ctx.beginPath()
    pts.forEach((p, i) => {
      if (!i) ctx.moveTo(px(p), py(p))
      else {
        const prev = pts[i - 1]
        const mx = (px(prev) + px(p)) / 2
        const my = (py(prev) + py(p)) / 2
        ctx.quadraticCurveTo(px(prev), py(prev), mx, my)
      }
    })
    ctx.lineTo(px(pts[pts.length - 1]), py(pts[pts.length - 1]))
    ctx.lineWidth = 38
    ctx.strokeStyle = 'rgba(0,169,232,0.18)'
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.lineWidth = 9
    ctx.strokeStyle = PRIMARY
    ctx.setLineDash([26, 16])
    ctx.stroke()
    ctx.restore()
    ctx.setLineDash([])
  }

  // 标题卡（标题较长时用两行，避免截断）
  const mapTitle = opts.title || '点位与作业路线示意图'
  const twoLine = [...mapTitle].length > 15
  const cardH = twoLine ? 166 : 122
  const cardW = Math.min(960, W - 180)
  ctx.save()
  ctx.shadowColor = 'rgba(10,27,51,0.16)'
  ctx.shadowBlur = 26
  ctx.shadowOffsetY = 8
  roundRect(ctx, 56, 40, cardW, cardH, 22)
  ctx.fillStyle = 'rgba(255,255,255,0.96)'
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = SKY
  roundRect(ctx, 82, 70, 8, twoLine ? 98 : 62, 4)
  ctx.fill()
  ctx.fillStyle = NAVY
  ctx.font = `700 ${twoLine ? 31 : 34}px ${FONT}`
  const titleLines = twoLine
    ? wrapText(ctx, mapTitle, 108, 100, cardW - 76, 38, 2)
    : wrapText(ctx, mapTitle, 108, 100, cardW - 76, 40, 1)
  ctx.fillStyle = MUTED
  ctx.font = `500 19px ${FONT}`
  wrapText(ctx, opts.subtitle || '方案阶段点位示意 · 以现场踏勘测线为准', 108, 100 + (twoLine ? 40 : 42) + (titleLines > 1 ? 12 : 0), cardW - 76, 24, 1)

  // 点位标记与标签
  pts.forEach((p, i) => {
    const x = px(p)
    const y = py(p)
    // 标记
    ctx.save()
    ctx.shadowColor = 'rgba(11,95,165,0.35)'
    ctx.shadowBlur = 18
    ctx.shadowOffsetY = 6
    ctx.beginPath()
    ctx.arc(x, y, 34, 0, Math.PI * 2)
    ctx.fillStyle = i === 0 ? '#0B5FA5' : SKY
    ctx.fill()
    ctx.restore()
    ctx.beginPath()
    ctx.arc(x, y, 34, 0, Math.PI * 2)
    ctx.lineWidth = 6
    ctx.strokeStyle = '#FFFFFF'
    ctx.stroke()
    ctx.fillStyle = '#FFFFFF'
    ctx.font = `700 28px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(String(i + 1), x, y + 1)

    // 标签
    ctx.font = `600 23px ${FONT}`
    const label = p.name
    const tw = Math.min(ctx.measureText(label).width, 300)
    const bw = tw + 32
    const bh = 46
    let bx = x - bw / 2
    let by = i % 2 === 0 ? y - 98 : y + 58
    bx = Math.max(24, Math.min(W - bw - 24, bx))
    by = Math.max(196, Math.min(H - bh - 30, by))
    ctx.save()
    ctx.shadowColor = 'rgba(10,27,51,0.14)'
    ctx.shadowBlur = 14
    ctx.shadowOffsetY = 4
    roundRect(ctx, bx, by, bw, bh, 12)
    ctx.fillStyle = 'rgba(255,255,255,0.97)'
    ctx.fill()
    ctx.restore()
    roundRect(ctx, bx, by, bw, bh, 12)
    ctx.lineWidth = 2
    ctx.strokeStyle = '#D8E5F2'
    ctx.stroke()
    ctx.fillStyle = NAVY
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, bx + 16, by + bh / 2 + 1, maxTextWidth(ctx, label, 280))
    ctx.textAlign = 'center'
  })

  // 指北针
  ctx.save()
  ctx.translate(W - 100, 104)
  ctx.beginPath()
  ctx.arc(0, 0, 46, 0, Math.PI * 2)
  ctx.fillStyle = 'rgba(255,255,255,0.95)'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#D8E5F2'
  ctx.stroke()
  ctx.fillStyle = PRIMARY
  ctx.beginPath()
  ctx.moveTo(0, -30)
  ctx.lineTo(12, 8)
  ctx.lineTo(0, 0)
  ctx.lineTo(-12, 8)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = NAVY
  ctx.font = `700 19px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('N', 0, 22)
  ctx.restore()

  // 图例
  const lx = 56
  const ly = H - 150
  ctx.save()
  ctx.shadowColor = 'rgba(10,27,51,0.12)'
  ctx.shadowBlur = 18
  roundRect(ctx, lx, ly, 420, 96, 18)
  ctx.fillStyle = 'rgba(255,255,255,0.96)'
  ctx.fill()
  ctx.restore()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  // 路线图例
  ctx.strokeStyle = PRIMARY
  ctx.lineWidth = 6
  ctx.setLineDash([16, 10])
  ctx.beginPath()
  ctx.moveTo(lx + 26, ly + 32)
  ctx.lineTo(lx + 100, ly + 32)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = NAVY
  ctx.font = `500 20px ${FONT}`
  ctx.fillText('作业路线', lx + 116, ly + 32)
  // 点位图例
  ctx.beginPath()
  ctx.arc(lx + 64, ly + 68, 15, 0, Math.PI * 2)
  ctx.fillStyle = SKY
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = '#fff'
  ctx.stroke()
  ctx.fillStyle = NAVY
  ctx.fillText('作业点位 / 补给点', lx + 116, ly + 69)

  // 说明条与页码风格
  ctx.fillStyle = MUTED
  ctx.font = `500 18px ${FONT}`
  ctx.textAlign = 'right'
  const note = opts.routeNote || '示意图：具体点位、路线与作业范围以现场踏勘与实测为准'
  ctx.fillText(note.length > 42 ? `${note.slice(0, 42)}…` : note, W - 56, H - 42)
  ctx.textAlign = 'left'
  ctx.fillText(opts.company || '广州赛特智能科技有限公司', 470, H - 42)

  return canvas.toDataURL('image/png')
}

function maxTextWidth(ctx, text, max) {
  const w = ctx.measureText(text).width
  return w > max ? max : w
}
