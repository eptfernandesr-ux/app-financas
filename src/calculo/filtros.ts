import { lerValor } from './dinheiro.ts'
import type { Ciclo, MovimentoCalculo } from './tipos.ts'

export interface Filtro {
  texto: string
  ciclo: Ciclo | null
  conta: string
  /** '' = todas; `null` = só por classificar. */
  categoria: string | null
}

const simples = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Procura na descrição, no texto original, na nota e na categoria; um valor (`23,40`) procura também o montante. */
export function filtrar<M extends MovimentoCalculo & { descricao: string; descricaoOriginal: string | null; nota: string }>(
  movimentos: readonly M[],
  f: Filtro,
): M[] {
  const palavras = simples(f.texto).split(/\s+/).filter(Boolean)
  const valor = f.texto.trim() ? lerValor(f.texto) : null
  return movimentos.filter((m) => {
    if (f.ciclo && (m.data < f.ciclo.inicio || (f.ciclo.fim !== null && m.data > f.ciclo.fim))) return false
    if (f.conta && m.conta !== f.conta) return false
    if (f.categoria !== '' && m.categoria !== f.categoria) return false
    if (palavras.length === 0) return true
    if (valor !== null && Math.abs(m.valor) === Math.abs(valor)) return true
    const onde = simples([m.descricao, m.descricaoOriginal, m.nota, m.categoria].join(' '))
    return palavras.every((p) => onde.includes(p))
  })
}
