import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gerarServiceWorker } from '../scripts/sem-internet.ts'

const modelo = readFileSync(new URL('../scripts/sw.js', import.meta.url), 'utf8')
const f = (nome: string, texto = nome) => ({ nome, bytes: new TextEncoder().encode(texto) })
const versao = (sw: string) => /'financas-' \+ "(\w+)"/.exec(sw)?.[1]

describe('funcionar sem internet', () => {
  const base = [f('index.html'), f('assets/a.js'), f('manifest.webmanifest'), f('sw.js')]
  it('guarda todos os ficheiros e a página como "./"', () => {
    expect(gerarServiceWorker(modelo, base)).toContain('const FICHEIROS = ["./","./assets/a.js","./manifest.webmanifest"]')
  })
  it('só muda de versão quando algum ficheiro muda', () => {
    const v = versao(gerarServiceWorker(modelo, base))
    expect(v).toHaveLength(12)
    expect(versao(gerarServiceWorker(modelo, [...base].reverse()))).toBe(v)
    expect(versao(gerarServiceWorker(modelo, [f('index.html', 'outro'), ...base.slice(1)]))).not.toBe(v)
  })
})
