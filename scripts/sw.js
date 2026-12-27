// Guarda no dispositivo os ficheiros da app (nunca os dados) para ela abrir sem internet.
const VERSAO = 'financas-' + '__VERSAO__'
const FICHEIROS = ['__FICHEIROS__']

// Tudo ou nada: se faltar um ficheiro, continua a versão anterior.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(FICHEIROS.map((f) => new Request(f, { cache: 'reload' })))))
})

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const nome of await caches.keys()) if (nome.startsWith('financas-') && nome !== VERSAO) await caches.delete(nome)
    await self.clients.claim()
  })())
})

// Só muda de versão quando a pessoa carrega em "Atualizar", para não perder o que está a escrever.
self.addEventListener('message', (e) => {
  if (e.data === 'atualizar') self.skipWaiting()
})

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return
  e.respondWith((async () => {
    const c = await caches.open(VERSAO)
    const guardado = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreVary: true })
    return guardado ?? fetch(e.request)
  })())
})
