import { useEffect, useRef } from 'react'

/** Põe o foco num elemento que normalmente não o recebe, sem mexer na posição da página. */
function focarEm(e: HTMLElement) {
  if (!e.hasAttribute('tabindex')) {
    e.tabIndex = -1
    e.addEventListener('blur', () => e.removeAttribute('tabindex'), { once: true })
  }
  e.focus({ preventScroll: true })
}

/** Para usar em `ref`: o elemento recebe o foco quando aparece, por exemplo um pedido de confirmação. */
export function focarAoAparecer(e: HTMLElement | null) {
  if (!e) return
  focarEm(e)
  e.scrollIntoView({ block: 'nearest' })
}

/** Abre a janela e, ao fechar de qualquer maneira, devolve o foco a quem a abriu. */
export function useJanela() {
  const janela = useRef<HTMLDialogElement>(null)
  const origem = useRef<Element | null>(null)
  useEffect(() => {
    origem.current ??= document.activeElement
    janela.current?.showModal()
    return () => {
      if (origem.current instanceof HTMLElement && origem.current !== document.body) origem.current.focus({ preventScroll: true })
    }
  }, [])
  return janela
}

/** Ao mudar de ecrã, o título do separador e o foco acompanham. `ecra` é `null` enquanto os dados não abriram. */
export function useAnunciarEcra(ecra: string | null) {
  const anterior = useRef<string | null>(null)
  useEffect(() => {
    if (ecra === null) return
    const titulo = document.querySelector<HTMLElement>('main h1')
    document.title = titulo ? `${titulo.textContent} · Finanças` : 'Finanças'
    if (titulo && anterior.current !== null && anterior.current !== ecra) focarEm(titulo)
    anterior.current = ecra
  }, [ecra])
}

/** Se o elemento com foco desaparecer, o foco passa para o bloco onde ele estava, em vez de voltar ao início da página. */
export function useFocoGuardado() {
  useEffect(() => {
    let caminho: HTMLElement[] = []
    const guardar = (e: FocusEvent) => {
      caminho = e.composedPath().filter((x) => x instanceof HTMLElement)
    }
    const observador = new MutationObserver(() => {
      if (!caminho[0] || caminho[0].isConnected || document.activeElement !== document.body) return
      const destino = caminho.find((e) => e.isConnected && e.matches('li, section, dialog, main'))
      if (destino) focarEm(destino)
    })
    addEventListener('focusin', guardar)
    observador.observe(document.body, { childList: true, subtree: true })
    return () => {
      removeEventListener('focusin', guardar)
      observador.disconnect()
    }
  }, [])
}
