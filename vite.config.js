import fs from 'node:fs'
import { defineConfig } from 'vite'

// 本地私有 AI 配置（gitignored，含真实 Key）：构建时注入 __AI_CONFIG__。
// 文件不存在（开源克隆场景）时注入空对象，走 translator.js 内置默认值 + 界面配置。
let localAIConfig = {}
const localConfigPath = new URL('./ai-translate.config.local.js', import.meta.url)
if (fs.existsSync(localConfigPath)) {
  // 用变量而非静态字符串：避免 Vite 加载配置时 esbuild 预解析可选文件而报错
  localAIConfig = (await import(localConfigPath.href)).default || {}
}

export default defineConfig({
  base: './',
  define: {
    __AI_CONFIG__: JSON.stringify(localAIConfig)
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
    outDir: 'dist',
    emptyOutDir: true
  },
  clearScreen: false,
  server: {
    watch: {
      ignored: ['**/src-tauri/target/**', '**/.workbuddy/tmp/**']
    }
  }
})
