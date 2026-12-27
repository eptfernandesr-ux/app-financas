import { compararCategorias, escolherPeriodo, media, topCategorias, type Escolha, type Periodo, type Variacao } from './analise.ts'
import { emCurso, ordenarCiclos } from './ciclos.ts'
import { agruparPorCiclo, mapaDeTipos, resumir, totaisPorCategoria, type Resumo } from './totais.ts'
import type { Categoria, Centimos, Ciclo, Metas, MovimentoCalculo } from './tipos.ts'

export interface DadosPainel {
  movimentos: readonly MovimentoCalculo[]
  categorias: readonly Categoria[]
  ciclos: readonly Ciclo[]
  metas: Metas
}

export interface LinhaCiclo {
  ciclo: Ciclo
  resumo: Resumo
  totais: Map<string, Centimos>
}

export interface Painel {
  periodo: Periodo
  rotulo: string
  /** `null` se não houver período anterior do mesmo tamanho. */
  rotuloAnterior: string | null
  resumo: Resumo
  resumoAnterior: Resumo | null
  totais: Map<string, Centimos>
  totaisAnteriores: Map<string, Centimos> | null
  top: ReturnType<typeof topCategorias>
  /** Todas as categorias correntes comparadas; vazio sem período anterior. */
  variacoes: Variacao[]
  /** Só as que subiram: primeiro os alertas, depois por diferença. */
  subidas: Variacao[]
  /** Todos os ciclos, do mais antigo para o mais recente. */
  porCiclo: LinhaCiclo[]
  foraDeCiclo: number
}

export function rotuloPeriodo(ciclos: readonly Ciclo[]): string {
  const [primeiro, ultimo] = [ciclos[0], ciclos.at(-1)]
  if (!primeiro || !ultimo) return ''
  return primeiro === ultimo ? primeiro.etiqueta : `${primeiro.etiqueta} a ${ultimo.etiqueta}`
}

/** Por omissão abre no último ciclo completo: o que está em curso ainda é parcial. */
export function escolhaInicial(ciclos: readonly Ciclo[]): Escolha {
  const lista = ordenarCiclos(ciclos)
  const ciclo = lista.findLast((c) => !emCurso(c)) ?? lista.at(-1)
  return ciclo ? { modo: 'intervalo', de: ciclo.etiqueta, ate: ciclo.etiqueta } : { modo: 'todos' }
}

export function montarPainel(d: DadosPainel, escolha: Escolha): Painel {
  const tipos = mapaDeTipos(d.categorias)
  const { porCiclo, foraDeCiclo } = agruparPorCiclo(d.movimentos, d.ciclos)
  const periodo = escolherPeriodo(d.ciclos, escolha)
  const juntar = (ciclos: readonly Ciclo[]) => ciclos.flatMap((c) => porCiclo.get(c.etiqueta) ?? [])

  const atuais = juntar(periodo.ciclos)
  const anteriores = periodo.anterior && juntar(periodo.anterior)
  const totais = totaisPorCategoria(atuais, tipos)
  const totaisAnteriores = anteriores && totaisPorCategoria(anteriores, tipos)
  const variacoes = totaisAnteriores ? compararCategorias(d.categorias, totais, totaisAnteriores, d.metas) : []
  return {
    periodo,
    rotulo: rotuloPeriodo(periodo.ciclos),
    rotuloAnterior: periodo.anterior && rotuloPeriodo(periodo.anterior),
    resumo: resumir(atuais, tipos),
    resumoAnterior: anteriores && resumir(anteriores, tipos),
    totais,
    totaisAnteriores,
    top: topCategorias(d.categorias, totais),
    variacoes,
    subidas: variacoes
      .filter((v) => v.estado === 'alerta' || v.estado === 'subiu')
      .sort((a, b) => Number(b.estado === 'alerta') - Number(a.estado === 'alerta') || b.diferenca - a.diferenca),
    porCiclo: ordenarCiclos(d.ciclos).map((ciclo) => {
      const m = porCiclo.get(ciclo.etiqueta)!
      return { ciclo, resumo: resumir(m, tipos), totais: totaisPorCategoria(m, tipos) }
    }),
    foraDeCiclo: foraDeCiclo.length,
  }
}

/** Média de uma categoria nos ciclos completos. */
export function mediaCategoria(porCiclo: readonly LinhaCiclo[], categoria: string): Centimos | null {
  return media(porCiclo.filter((l) => !emCurso(l.ciclo)).map((l) => l.totais.get(categoria) ?? 0))
}

const CONTAS_DA_CASA: [string, RegExp][] = [
  ['Telecom.', /^telecom/i],
  ['Água', /^água/i],
  ['Luz', /^(energia|luz|eletricidade)/i],
]

/** Telecomunicações, Água e Luz nos últimos cinco ciclos até ao fim do período. */
export function contasDaCasa(p: Painel, categorias: readonly Categoria[]) {
  const fim = p.porCiclo.findIndex((l) => l.ciclo.etiqueta === p.periodo.ciclos.at(-1)?.etiqueta)
  const linhas = p.porCiclo.slice(Math.max(0, fim - 4), fim + 1)
  const contas = CONTAS_DA_CASA.flatMap(([nome, padrao]) => {
    const nomes = categorias.filter((c) => padrao.test(c.nome)).map((c) => c.nome)
    return nomes.length ? [{ nome, valores: linhas.map((l) => nomes.reduce((s, n) => s + (l.totais.get(n) ?? 0), 0)) }] : []
  })
  return { ciclos: linhas.map((l) => l.ciclo), contas }
}
