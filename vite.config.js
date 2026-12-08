import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from 'tailwindcss'

function offlineAppShell() {
  return {
    name: 'near-me-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const manifest = JSON.parse(readFileSync(new URL('./public/app.webmanifest', import.meta.url), 'utf8'))
        const publicFiles = ['app.webmanifest', 'mark.svg', 'icons/apple-touch-icon.png', ...manifest.icons.map((icon) => icon.src)]
        const files = [...Object.keys(bundle).filter((path) => !path.endsWith('.map')), ...publicFiles].sort()
        const worker = readFileSync(new URL('./src/offline-worker.js', import.meta.url), 'utf8')
        const hash = createHash('sha256').update(worker).update(files.join('\n')).update(bundle['index.html'].source)
        for (const path of publicFiles) hash.update(readFileSync(new URL(`./public/${path}`, import.meta.url)))
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: `const shellVersion = '${hash.digest('hex').slice(0, 20)}'\nconst shellFiles = ${JSON.stringify(files)}\n${worker}`,
        })
      },
    },
  }
}

export default defineConfig(({ mode }) => {
  if (mode === 'native') {
    const env = loadEnv(mode, process.cwd(), 'VITE_')
    const url = URL.parse(env.VITE_SUPABASE_URL?.trim())
    if (url?.protocol !== 'https:' || url.username || url.password || !/^sb_publishable_\S+$/.test(env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '')) {
      throw new Error('App installers require an HTTPS VITE_SUPABASE_URL and an sb_publishable_ VITE_SUPABASE_PUBLISHABLE_KEY.')
    }
  }

  return {
    plugins: [react(), mode !== 'native' && offlineAppShell()],
    css: { postcss: { plugins: [tailwindcss()] } },
  }
})
