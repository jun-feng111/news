import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { fileURLToPath } from 'node:url'
import { createAiHandler } from './server/ai-proxy.mjs'
import { createDataApiHandler } from './server/data-api.mjs'

const rootDir = fileURLToPath(new URL('.', import.meta.url))
// 有服务器后用分包构建（路由懒加载 + 资源长缓存 + 浏览器并行下载）；静态单文件场景设 SINGLE_FILE=1 即可回退
const useSingleFile = process.env.SINGLE_FILE === '1'

function apiProxyPlugin() {
  return {
    name: 'local-api-proxy',
    configureServer(server) {
      const handleAi = createAiHandler({ rootDir })
      const handleData = createDataApiHandler({ rootDir })
      server.middlewares.use(async (req, res, next) => {
        try {
          const u = req.url || ''
          if (u.startsWith('/api/data/') || u.startsWith('/api/state/') || u.startsWith('/api/workspace/') || u.startsWith('/api/kb/')) {
            await handleData(req, res)
          } else if (u.startsWith('/api/ai/')) {
            await handleAi(req, res)
          } else {
            next()
          }
        } catch (e) {
          res.statusCode = 500
          res.end(String(e?.message || e))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [...(useSingleFile ? [viteSingleFile()] : []), vue(), apiProxyPlugin()],
  base: './',
  build: {
    outDir: 'dist',
    copyPublicDir: false,
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: 'src/entry.html',
      output: {
        ...(useSingleFile ? {} : {
          manualChunks(id) {
            if (id.includes('node_modules/element-plus') || id.includes('node_modules/@element-plus')) return 'vendor-element'
            if (id.includes('node_modules/vue') || id.includes('node_modules/@vue')) return 'vendor-vue'
          },
        }),
      },
    },
  },
})
