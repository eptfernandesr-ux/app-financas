import { media, totalInvestido } from './analise.ts'
import { emCurso, ordenarCiclos } from './ciclos.ts'
import { agruparPorCiclo } from './totais.ts'
import type { LinhaCiclo } from './painel.ts'
import type { Categoria, Centimos, Ciclo, DataISO, MovimentoCalculo } from './tipos.ts'

export interface RegistoSaldo {
  conta: string
  data: DataISO | null
  saldo: Centimos
}
export interface ContaPoupanca<R extends RegistoSaldo = RegistoSaldo> {
  conta: string
  atual: R
  /** Um registo por dia, do mais recente para o mais antigo. Inclui o atual. */
  historico: R[]
}

/** `registos` vêm pela ordem em que foram gravados: no mesmo dia, ganha o último. */
export function contasPoupanca<R extends RegistoSaldo>(registos: readonly R[]): ContaPoupanca<R>[] {
  const contas = new Map<string, Map<string, R>>()
  for (const r of registos) {
    if (!contas.has(r.conta)) contas.set(r.conta, new Map())
    contas.get(r.conta)!.set(r.data ?? '', r)
  }
  return [...contas].map(([conta, porDia]) => {
    const historico = [...porDia].sort(([a], [b]) => (a < b ? 1 : -1)).map(([, r]) => r)
    return { conta, atual: historico[0]!, historico }
  }).sort((a, b) => b.atual.saldo - a.atual.saldo || a.conta.localeCompare(b.conta, 'pt'))
}

export interface Plano {
  categoria: string
  aporteMensal: Centimos | null
  valorMercado: Centimos | null
  data: DataISO | null
  rentabilidade: number | null
}
export interface ResumoPlano {
  aportes: { ciclo: Ciclo; valor: Centimos }[]
  totalAportado: Centimos
  /** Desde o início do plano, também antes do primeiro ciclo da app. */
  investido: Centimos | null
  maisValia: Centimos | null
  /** Aportes feitos depois da data do valor de mercado, que ele ainda não inclui. */
  depoisDoValor: Centimos
}

export function resumirPlano(p: Plano, porCiclo: readonly LinhaCiclo[], movimentos: readonly MovimentoCalculo[]): ResumoPlano {
  const aportes = porCiclo.map((l) => ({ ciclo: l.ciclo, valor: l.totais.get(p.categoria) ?? 0 }))
  const investido = p.valorMercado !== null && p.rentabilidade !== null ? totalInvestido(p.valorMercado, p.rentabilidade) : null
  const depois = p.data === null ? 0 : movimentos.reduce((s, m) => (m.categoria === p.categoria && m.data > p.data! ? s - m.valor : s), 0)
  return {
    aportes,
    totalAportado: aportes.reduce((s, a) => s + a.valor, 0),
    investido,
    maisValia: investido === null ? null : p.valorMercado! - investido,
    depoisDoValor: depois,
  }
}

/** O que saiu do BPI para o Revolut em cada ciclo, e a média dos últimos três completos. */
export function transferenciasBpiRevolut(movimentos: readonly MovimentoCalculo[], categorias: readonly Categoria[], ciclos: readonly Ciclo[]) {
  const nomes = new Set(categorias.filter((c) => c.tipo === 'Interno' && /bpi/i.test(c.nome) && /revolut/i.test(c.nome)).map((c) => c.nome))
  const { porCiclo } = agruparPorCiclo(movimentos, ciclos)
  const linhas = ordenarCiclos(ciclos).map((ciclo) => ({
    ciclo,
    valor: porCiclo.get(ciclo.etiqueta)!.reduce((s, m) => (/bpi/i.test(m.conta) && m.valor < 0 && m.categoria !== null && nomes.has(m.categoria) ? s - m.valor : s), 0),
  }))
  const ultimos = linhas.filter((l) => !emCurso(l.ciclo)).slice(-3)
  return { ultimos, media: media(ultimos.map((l) => l.valor)) }
}
