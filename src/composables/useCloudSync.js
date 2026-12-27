// 云端 API 通用请求：超时控制 + 失败静默返回 null（静态托管如 GitHub Pages 上自动回退纯本地模式）

export function isStaticOnlyHost() {
  if (typeof window === 'undefined') return true
  return /\.(pages\.dev|github\.io)$/i.test(window.location.hostname)
}

export async function apiJson(url, { method = 'GET', body, timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: ctrl.signal,
      credentials: 'same-origin',
    })
    if (!res.ok) return null
    const data = await res.json()
    return data && data.ok !== false ? data : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** 当前页面路由基础前缀（兼容 hash 路由部署在 / 下） */
export function apiBasePath() {
  if (typeof window === 'undefined') return ''
  // 站点部署在根路径，直接用绝对路径即可；若以后放在子路径如 /news/，从 pathname 推断
  const m = window.location.pathname.match(/^(.*)\/index\.html$/)
  return m ? m[1] : ''
}
