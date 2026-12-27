import { diferencaReconciliacao } from '../calculo/analise.ts'
import { agruparPorCiclo, mapaDeTipos, resumir, totaisPorCategoria, type Resumo } from '../calculo/totais.ts'
import type { Categoria, Centimos, Ciclo, MovimentoCalculo } from '../calculo/tipos.ts'
import type { ConteudoExcel, SaldoCiclo } from './excel.ts'

export interface Diferenca {
  rotulo: string
  app: Centimos
  excel: Centimos
}
export interface VerificacaoCiclo {
  ciclo: Ciclo
  resumo: Resumo
  porCategoria: { categoria: Categoria; valor: Centimos; movimentos: number }[]
  /** 0 = o saldo do extrato bate certo. */
  saldos: { conta: string; diferenca: Centimos }[]
  /** `null` se o Excel não guardou os totais; vazio se tudo coincide. */
  diferencas: Diferenca[] | null
  comparados: number
}
export interface Verificacao {
  ciclos: VerificacaoCiclo[]
  foraDeCiclo: number
  tudoCerto: boolean
}

export interface DadosAVerificar {
  movimentos: readonly MovimentoCalculo[]
  categorias: readonly Categoria[]
  ciclos: readonly Ciclo[]
  saldos: readonly SaldoCiclo[]
  totaisExcel: ConteudoExcel['totaisExcel']
}

/** Indicadores da folha Análise, pelo início do rótulo. */
const INDICADORES: [string, (r: Resumo) => Centimos][] = [
  ['Receitas', (r) => r.receitas],
  ['Despesas fixas', (r) => r.fixas],
  ['Despesas essenciais variáveis', (r) => r.essenciaisVariaveis],
  ['Despesas discricionárias', (r) => r.discricionarias],
  ['Despesas correntes (total)', (r) => r.despesasCorrentes],
  ['Sobra do ciclo', (r) => r.sobra],
  ['Projeto casa', (r) => r.projetoCasa],
  ['Investimento', (r) => r.investimento],
  ['Resultado de caixa', (r) => r.resultadoCaixa],
  ['Movimentos internos', (r) => r.internos],
  ['Reposições', (r) => r.neutros],
  ['Variação do saldo', (r) => r.variacaoSaldo],
]

export function verificar(d: DadosAVerificar): Verificacao {
  const tipos = mapaDeTipos(d.categorias)
  const { porCiclo, foraDeCiclo } = agruparPorCiclo(d.movimentos, d.ciclos)
  const ciclos = d.ciclos.map((ciclo): VerificacaoCiclo => {
    const movimentos = porCiclo.get(ciclo.etiqueta)!
    const resumo = resumir(movimentos, tipos)
    const totais = totaisPorCategoria(movimentos, tipos)
    const excel = d.totaisExcel?.get(ciclo.etiqueta)
    const diferencas: Diferenca[] = []
    let comparados = 0
    if (excel) {
      const conferir = (rotulo: string, app: Centimos, valor: Centimos | undefined) => {
        if (valor === undefined) return
        comparados++
        if (app !== valor) diferencas.push({ rotulo, app, excel: valor })
      }
      for (const [inicio, calcular] of INDICADORES) {
        const rotulo = [...excel.keys()].find((r) => r.startsWith(inicio))
        if (rotulo) conferir(rotulo, calcular(resumo), excel.get(rotulo))
      }
      const comoExcel = totaisPorCategoria(movimentos, tipos, true)
      for (const c of d.categorias) conferir(c.nome, comoExcel.get(c.nome) ?? 0, excel.get(c.nome))
    }
    return {
      ciclo,
      resumo,
      porCategoria: d.categorias
        .map((categoria) => ({
          categoria,
          valor: totais.get(categoria.nome) ?? 0,
          movimentos: movimentos.filter((m) => m.categoria === categoria.nome).length,
        }))
        .filter((c) => c.movimentos > 0),
      saldos: d.saldos
        .filter((s) => s.ciclo === ciclo.etiqueta)
        .map((s) => ({ conta: s.conta, diferenca: diferencaReconciliacao(s.inicial, movimentos.filter((m) => m.conta === s.conta && (!s.ate || m.data <= s.ate)), s.final) })),
      diferencas: excel ? diferencas : null,
      comparados,
    }
  })
  return {
    ciclos,
    foraDeCiclo: foraDeCiclo.length,
    tudoCerto: foraDeCiclo.length === 0 && ciclos.every((c) => c.saldos.every((s) => s.diferenca === 0) && !c.diferencas?.length),
  }
}
