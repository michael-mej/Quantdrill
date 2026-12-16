import { createHash } from 'node:crypto'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function offlineCache(): Plugin {
  return {
    name: 'quantdrill-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const files = [...new Set(['index.html', ...Object.keys(bundle)])].sort()
      const hash = createHash('sha256')
      for (const file of files) {
        const asset = bundle[file]
        hash.update(file)
        if (asset) hash.update(asset.type === 'asset' ? asset.source : asset.code)
      }
      const version = hash.digest('hex').slice(0, 16)
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `
const prefix = 'quantdrill:' + self.registration.scope + ':';
const name = prefix + '${version}';
const home = new URL('index.html', self.registration.scope).href;
const assets = new Set(${JSON.stringify(files)}.map(file => new URL(file, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll([...assets])));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== name)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && request.url.startsWith(self.registration.scope)) {
    event.respondWith((async () => {
      const response = await fetch(request, { cache: 'no-cache' }).catch(() => undefined);
      if (response && response.status < 500) return response;
      const cached = await caches.open(name).then(cache => cache.match(home));
      return cached || response || Response.error();
    })());
  } else if (assets.has(request.url)) {
    // Static build assets are identical for every request header combination.
    event.respondWith(caches.open(name).then(cache => cache.match(request.url, { ignoreVary: true })).then(cached => cached || fetch(request)));
  }
});
`,
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = loadEnv(mode, process.cwd())
  return {
    base: process.env.PAGES_BASE ?? '/',
    plugins: [react(), offlineCache()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: VITE_SUPABASE_URL && VITE_SUPABASE_ANON_KEY
            ? id => id.includes('/node_modules/@supabase/') ? 'supabase' : undefined
            : undefined,
        },
      },
    },
  }
})
