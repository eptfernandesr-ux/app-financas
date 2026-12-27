import { emCurso, ordenarCiclos } from './ciclos.ts'
import { diasEntre } from './datas.ts'
import type { Ciclo, MovimentoCalculo } from './tipos.ts'

/**
 * Procura um ordenado novo depois do início do ciclo em curso. Só propõe: quem confirma é o utilizador.
 * Aprende com o histórico qual é o ordenado: a maior entrada do dia em que cada ciclo começou.
 */
export function procurarOrdenado<M extends MovimentoCalculo>(movimentos: readonly M[], ciclos: readonly Ciclo[]): M | null {
  const lista = ordenarCiclos(ciclos)
  const ultimo = lista.at(-1)
  if (!ultimo || !emCurso(ultimo)) return null
  const anteriores = lista.flatMap((c) => {
    const entradas = movimentos.filter((m) => m.data === c.inicio && m.valor > 0).sort((a, b) => b.valor - a.valor)
    return entradas[0] ?? []
  })
  if (anteriores.length === 0) return null
  const minimo = Math.min(...anteriores.map((m) => m.valor)) * 0.85
  const conhecido = (m: M) => anteriores.some((a) => a.conta === m.conta && (m.categoria === null || a.categoria === m.categoria))
  return movimentos
    .filter((m) => diasEntre(ultimo.inicio, m.data) >= 20 && m.valor >= minimo && conhecido(m))
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor))[0] ?? null
}
