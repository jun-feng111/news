import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { fileURLToPath } from 'node:url'
import { createAiHandler } from './server/ai-proxy.mjs'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

// 开发模式（npm run dev）下同样提供 /api/ai 代理，复用本地 Key
function aiProxyPlugin() {
  return {
    name: 'local-ai-proxy',
    configureServer(server) {
      const handleAi = createAiHandler({ rootDir })
      server.middlewares.use((req, res, next) => {
        if (req.url && req.url.startsWith('/api/ai/')) {
          handleAi(req, res).catch((e) => {
            res.statusCode = 500
            res.end(String(e?.message || e))
          })
        } else {
          next()
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [vue(), viteSingleFile(), aiProxyPlugin()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: 'src/entry.html',
    },
  },
})
