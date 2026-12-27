import { cicloDaData } from './ciclos.ts'
import type { Categoria, Centimos, Ciclo, MovimentoCalculo, Tipo } from './tipos.ts'

export type MapaTipos = ReadonlyMap<string, Tipo>

export const mapaDeTipos = (categorias: readonly Categoria[]): MapaTipos =>
  new Map(categorias.map((c) => [c.nome, c.tipo]))

/** Tipo de um movimento, ou `null` se estiver por classificar. */
export function tipoDoMovimento(m: MovimentoCalculo, tipos: MapaTipos): Tipo | null {
  return m.tipoManual ?? (m.categoria === null ? null : (tipos.get(m.categoria) ?? null))
}

const CORRENTES: ReadonlySet<Tipo> = new Set<Tipo>(['Fixa', 'Essencial variável', 'Discricionária'])
export const eDespesaCorrente = (t: Tipo) => CORRENTES.has(t)
const grupo = (t: Tipo) => (eDespesaCorrente(t) ? 'corrente' : t)

/** Evita `-0`, que aparece ao trocar o sinal de um total a zero. */
const simetrico = (n: number) => (n === 0 ? 0 : -n)

export interface Resumo {
  receitas: Centimos
  fixas: Centimos
  essenciaisVariaveis: Centimos
  discricionarias: Centimos
  /** Fixa + Essencial variável. */
  necessidades: Centimos
  despesasCorrentes: Centimos
  sobra: Centimos
  /** `null` quando não há receitas. */
  taxaPoupanca: number | null
  projetoCasa: Centimos
  investimento: Centimos
  resultadoCaixa: Centimos
  /** Com sinal: + entrou nas contas à ordem. */
  internos: Centimos
  neutros: Centimos
  porClassificar: Centimos
  numeroPorClassificar: number
  variacaoSaldo: Centimos
}

export function resumir(movimentos: readonly MovimentoCalculo[], tipos: MapaTipos): Resumo {
  const soma = new Map<Tipo, Centimos>()
  let porClassificar = 0
  let numeroPorClassificar = 0
  let variacaoSaldo = 0
  for (const m of movimentos) {
    variacaoSaldo += m.valor
    const tipo = tipoDoMovimento(m, tipos)
    if (tipo === null) {
      porClassificar += m.valor
      numeroPorClassificar++
    } else {
      soma.set(tipo, (soma.get(tipo) ?? 0) + m.valor)
    }
  }
  const s = (t: Tipo) => soma.get(t) ?? 0
  const receitas = s('Receita')
  const fixas = simetrico(s('Fixa'))
  const essenciaisVariaveis = simetrico(s('Essencial variável'))
  const discricionarias = simetrico(s('Discricionária'))
  const necessidades = fixas + essenciaisVariaveis
  const despesasCorrentes = necessidades + discricionarias
  const sobra = receitas - despesasCorrentes
  const projetoCasa = simetrico(s('Pontual (casa)'))
  const investimento = simetrico(s('Poupança/Invest.'))
  return {
    receitas,
    fixas,
    essenciaisVariaveis,
    discricionarias,
    necessidades,
    despesasCorrentes,
    sobra,
    taxaPoupanca: fracaoDasReceitas(sobra, receitas),
    projetoCasa,
    investimento,
    resultadoCaixa: sobra - projetoCasa - investimento,
    internos: s('Interno'),
    neutros: s('Neutro'),
    porClassificar,
    numeroPorClassificar,
    variacaoSaldo,
  }
}

export function fracaoDasReceitas(valor: Centimos, receitas: Centimos): number | null {
  return receitas > 0 ? valor / receitas : null
}

/**
 * Total por categoria, positivo no sentido natural do tipo: receitas e movimentos
 * internos/neutros com o sinal do extrato, tudo o resto como gasto.
 * Reembolsos dentro de uma categoria de despesa abatem ao gasto.
 *
 * Um movimento com um tipo escolhido à mão que conta noutro grupo (ex.: Neutro) sai do
 * total da categoria, para esta somar o mesmo que o Painel. O Excel soma-o na mesma;
 * `comoExcel` faz igual, para comparar os dois.
 */
export function totaisPorCategoria(
  movimentos: readonly MovimentoCalculo[],
  tipos: MapaTipos,
  comoExcel = false,
): Map<string, Centimos> {
  const totais = new Map<string, Centimos>()
  for (const m of movimentos) {
    if (m.categoria === null) continue
    const tipo = tipos.get(m.categoria)
    if (!comoExcel && m.tipoManual && tipo && grupo(m.tipoManual) !== grupo(tipo)) continue
    const sinal = tipo === 'Receita' || tipo === 'Interno' || tipo === 'Neutro' ? 1 : -1
    totais.set(m.categoria, (totais.get(m.categoria) ?? 0) + sinal * m.valor)
  }
  return totais
}

export interface MovimentosPorCiclo<M extends MovimentoCalculo> {
  porCiclo: Map<string, M[]>
  /** Movimentos com data fora de todos os ciclos. Mostrar sempre, nunca ignorar. */
  foraDeCiclo: M[]
}

export function agruparPorCiclo<M extends MovimentoCalculo>(
  movimentos: readonly M[],
  ciclos: readonly Ciclo[],
): MovimentosPorCiclo<M> {
  const porCiclo = new Map<string, M[]>(ciclos.map((c) => [c.etiqueta, []]))
  const foraDeCiclo: M[] = []
  for (const m of movimentos) {
    const ciclo = cicloDaData(ciclos, m.data)
    if (ciclo) porCiclo.get(ciclo.etiqueta)!.push(m)
    else foraDeCiclo.push(m)
  }
  return { porCiclo, foraDeCiclo }
}
