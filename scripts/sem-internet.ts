// Prepara a versão final para funcionar sem internet: junta o service worker, com a lista de todos os
// ficheiros da app, e uma regra que impede a página de falar com qualquer outro endereço.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Plugin } from 'vite'

const REGRA = [
  "default-src 'self'", "connect-src 'self'", "img-src 'self' data: blob:", "style-src 'self' 'unsafe-inline'", "worker-src 'self' blob:",
  "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ')

/** O nome da versão depende só do conteúdo: sem alterações, os telemóveis não descarregam nada. */
export function gerarServiceWorker(modelo: string, ficheiros: { nome: string; bytes: Uint8Array }[]): string {
  const lista = ficheiros.filter((f) => f.nome !== 'sw.js').sort((a, b) => (a.nome < b.nome ? -1 : 1))
  const resumo = createHash('sha256').update(modelo)
  for (const f of lista) resumo.update(f.nome).update('\0').update(f.bytes)
  // A página é guardada como "./": alguns alojamentos redirecionam "index.html", e uma resposta redirecionada não abre sem internet.
  const enderecos = ['./', ...lista.filter((f) => f.nome !== 'index.html').map((f) => `./${f.nome}`)]
  return modelo.replace("'__VERSAO__'", JSON.stringify(resumo.digest('hex').slice(0, 12))).replace("['__FICHEIROS__']", JSON.stringify(enderecos))
}

export function semInternet(): Plugin {
  let pasta = ''
  return {
    name: 'sem-internet',
    apply: 'build',
    configResolved(c) { pasta = join(c.root, c.build.outDir) },
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: REGRA }, injectTo: 'head-prepend' }],
    closeBundle() {
      const ficheiros = readdirSync(pasta, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
        const caminho = join(f.parentPath, f.name)
        return { nome: relative(pasta, caminho).replaceAll('\\', '/'), bytes: readFileSync(caminho) }
      })
      writeFileSync(join(pasta, 'sw.js'), gerarServiceWorker(readFileSync(new URL('./sw.js', import.meta.url), 'utf8'), ficheiros))
    },
  }
}
