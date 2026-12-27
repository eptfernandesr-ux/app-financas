import { useSyncExternalStore } from 'react'

interface PedidoInstalar extends Event {
  prompt(): Promise<unknown>
}

interface Estado {
  /** A app já abre sem internet neste dispositivo. */
  pronta: boolean
  /** Há uma versão nova descarregada, à espera. */
  nova: ServiceWorker | null
  /** O browser deixa instalar com um botão (Android e computador). */
  pedido: PedidoInstalar | null
  instalada: boolean
}

const naAppInstalada = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** iPhone e iPad. Os iPad recentes dizem que são Mac, mas têm ecrã tátil. */
export const eIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

let estado: Estado = { pronta: false, nova: null, pedido: null, instalada: false }
const ouvintes = new Set<() => void>()
function mudar(parte: Partial<Estado>) {
  estado = { ...estado, ...parte }
  for (const o of ouvintes) o()
}

export function useInstalacao(): Estado {
  return useSyncExternalStore((o) => { ouvintes.add(o); return () => ouvintes.delete(o) }, () => estado)
}

export function prepararInstalacao() {
  mudar({ instalada: naAppInstalada() })
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); mudar({ pedido: e as PedidoInstalar }) })
  addEventListener('appinstalled', () => mudar({ pedido: null, instalada: true }))
  if (naAppInstalada()) void navigator.storage?.persist?.().catch(() => false)
  // Só na versão final: durante o desenvolvimento guardaria ficheiros antigos.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void registar().catch(() => undefined)
}

async function registar() {
  void navigator.serviceWorker.ready.then(() => mudar({ pronta: true }))
  const r = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
  const ver = () => { if (r.waiting && navigator.serviceWorker.controller) mudar({ nova: r.waiting }) }
  ver()
  r.addEventListener('updatefound', () => r.installing?.addEventListener('statechange', ver))
  // No telemóvel a app fica aberta dias seguidos: volta a procurar quando aparece no ecrã.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void r.update().catch(() => undefined) })
}

export function atualizar() {
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  estado.nova?.postMessage('atualizar')
}

export async function instalar() {
  const pedido = estado.pedido
  mudar({ pedido: null })
  await pedido?.prompt()
}
