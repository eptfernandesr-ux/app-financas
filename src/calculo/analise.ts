import { emCurso, ordenarCiclos } from './ciclos.ts'
import { fracaoDasReceitas, type Resumo } from './totais.ts'
import type { Categoria, Centimos, Ciclo, Metas, Tipo } from './tipos.ts'

// ---------- Período ----------

export type Escolha =
  | { modo: 'intervalo'; de: string; ate: string }
  | { modo: 'ultimos'; quantos: 3 | 6 | 12 }
  | { modo: 'completos' }
  | { modo: 'todos' }

export interface Periodo {
  ciclos: Ciclo[]
  /** `null` se não houver histórico suficiente para um período anterior do mesmo tamanho. */
  anterior: Ciclo[] | null
  temCicloEmCurso: boolean
}

export function escolherPeriodo(ciclos: readonly Ciclo[], escolha: Escolha): Periodo {
  const lista = ordenarCiclos(ciclos)
  let inicio = 0
  let fim = lista.length - 1
  if (escolha.modo === 'intervalo') {
    const a = lista.findIndex((c) => c.etiqueta === escolha.de)
    const b = lista.findIndex((c) => c.etiqueta === escolha.ate)
    if (a < 0 || b < 0) return { ciclos: [], anterior: null, temCicloEmCurso: false }
    inicio = Math.min(a, b)
    fim = Math.max(a, b)
  } else if (escolha.modo === 'ultimos') {
    inicio = Math.max(0, lista.length - escolha.quantos)
  } else if (escolha.modo === 'completos') {
    fim = lista.findLastIndex((c) => !emCurso(c))
  }
  const escolhidos = lista.slice(inicio, fim + 1)
  const inicioAnterior = inicio - escolhidos.length
  return {
    ciclos: escolhidos,
    anterior: escolhidos.length > 0 && inicioAnterior >= 0 ? lista.slice(inicioAnterior, inicio) : null,
    temCicloEmCurso: escolhidos.some(emCurso),
  }
}

// ---------- 50/30/20 ----------

export interface Bloco {
  valor: Centimos
  fracao: number | null
  meta: number
  /** `null` quando não há receitas. */
  cumpre: boolean | null
}

export function blocos503020(r: Resumo, metas: Metas): { necessidades: Bloco; despesas: Bloco; sobra: Bloco } {
  const bloco = (valor: Centimos, meta: number, cumpre: (f: number) => boolean): Bloco => {
    const fracao = fracaoDasReceitas(valor, r.receitas)
    return { valor, fracao, meta, cumpre: fracao === null ? null : cumpre(fracao) }
  }
  return {
    necessidades: bloco(r.necessidades, metas.necessidades, (f) => f <= metas.necessidades),
    despesas: bloco(r.discricionarias, metas.despesas, (f) => f <= metas.despesas),
    sobra: bloco(r.sobra, metas.taxaPoupanca, (f) => f >= metas.taxaPoupanca),
  }
}

// ---------- Subidas e alertas ----------

const CORRENTES: ReadonlySet<Tipo> = new Set<Tipo>(['Fixa', 'Essencial variável', 'Discricionária'])
export const eDespesaCorrente = (t: Tipo) => CORRENTES.has(t)

export type Estado = 'alerta' | 'subiu' | 'igual' | 'desceu'

export interface Variacao {
  categoria: string
  tipo: Tipo
  atual: Centimos
  anterior: Centimos
  diferenca: Centimos
  /** `null` quando não havia gasto no período anterior. */
  percentagem: number | null
  /** Sem gasto no período anterior: mostrar "novo". */
  novo: boolean
  estado: Estado
}

/** Compara o gasto por categoria corrente entre dois períodos. O limite em euros é fixo, seja qual for o tamanho do período. */
export function compararCategorias(
  categorias: readonly Categoria[],
  atual: ReadonlyMap<string, Centimos>,
  anterior: ReadonlyMap<string, Centimos>,
  metas: Metas,
): Variacao[] {
  const resultado: Variacao[] = []
  for (const c of categorias) {
    if (!eDespesaCorrente(c.tipo)) continue
    const a = atual.get(c.nome) ?? 0
    const b = anterior.get(c.nome) ?? 0
    if (a === 0 && b === 0) continue
    const diferenca = a - b
    // Um período anterior com mais reembolsos do que gastos também não serve de base.
    const temBase = b > 0
    const percentagem = temBase ? diferenca / b : null
    let estado: Estado = diferenca === 0 ? 'igual' : diferenca < 0 ? 'desceu' : 'subiu'
    if (
      estado === 'subiu' &&
      diferenca >= metas.alertaMinimo &&
      (percentagem === null || percentagem >= metas.alertaPercentagem)
    ) {
      estado = 'alerta'
    }
    resultado.push({
      categoria: c.nome,
      tipo: c.tipo,
      atual: a,
      anterior: b,
      diferenca,
      percentagem,
      novo: b === 0 && a > 0,
      estado,
    })
  }
  return resultado
}

/** As que mais gastaram, por ordem. Só despesas correntes com gasto. */
export function topCategorias(
  categorias: readonly Categoria[],
  totais: ReadonlyMap<string, Centimos>,
  quantas = 10,
): { categoria: string; tipo: Tipo; valor: Centimos }[] {
  return categorias
    .filter((c) => eDespesaCorrente(c.tipo))
    .map((c) => ({ categoria: c.nome, tipo: c.tipo, valor: totais.get(c.nome) ?? 0 }))
    .filter((c) => c.valor > 0)
    .sort((x, y) => y.valor - x.valor || x.categoria.localeCompare(y.categoria, 'pt'))
    .slice(0, quantas)
}

// ---------- Médias, fundo de emergência, investimento ----------

/** Média exata, por arredondar (arredonda-se só ao mostrar); `null` sem valores. */
export function media(valores: readonly Centimos[]): Centimos | null {
  if (valores.length === 0) return null
  return valores.reduce((s, v) => s + v, 0) / valores.length
}

/** Média de um valor nos ciclos completos. O ciclo em curso nunca entra. */
export function mediaCiclosCompletos(
  ciclos: readonly Ciclo[],
  resumos: ReadonlyMap<string, Resumo>,
  valor: (r: Resumo) => Centimos,
  ultimos?: number,
): Centimos | null {
  let completos = ordenarCiclos(ciclos).filter((c) => !emCurso(c))
  if (ultimos !== undefined) completos = ultimos > 0 ? completos.slice(-ultimos) : []
  return media(completos.flatMap((c) => resumos.get(c.etiqueta) ?? []).map(valor))
}

export interface FundoEmergencia {
  alvo: Centimos
  atual: Centimos
  mesesCobertos: number | null
  /** Zero quando o alvo já foi atingido. */
  falta: Centimos
}

export function fundoEmergencia(mediaEssenciais: Centimos, poupanca: Centimos, meses: number): FundoEmergencia {
  const alvo = Math.round(mediaEssenciais * meses)
  return {
    alvo,
    atual: poupanca,
    mesesCobertos: mediaEssenciais > 0 ? poupanca / mediaEssenciais : null,
    falta: Math.max(0, alvo - poupanca),
  }
}

/** Total investido = valor de mercado ÷ (1 + rentabilidade). `rentabilidade` em fração: 0.1 = 10%. */
export function totalInvestido(valorMercado: Centimos, rentabilidade: number): Centimos | null {
  return rentabilidade > -1 ? Math.round(valorMercado / (1 + rentabilidade)) : null
}

// ---------- Reconciliação ----------

/** Diferença a explicar: 0 = certo. Nunca se corrige com um movimento de acerto. */
export function diferencaReconciliacao(
  saldoInicial: Centimos,
  movimentos: readonly { valor: Centimos }[],
  saldoFinal: Centimos,
): Centimos {
  return saldoInicial + movimentos.reduce((s, m) => s + m.valor, 0) - saldoFinal
}
