import { useLiveQuery } from 'dexie-react-hooks'
import { ordenarCiclos } from '../calculo/ciclos.ts'
import { bd, lerMetas, type BaseDeDados } from './bd.ts'

/** Todos os dados da app. Qualquer alteração na base de dados atualiza logo todos os ecrãs. */
export async function lerTudo(base: BaseDeDados = bd) {
  const [movimentos, categorias, ciclos, saldos, regras, metas, importacoes, revistas, poupancas, controlos, planos, alteracao, copia] = await Promise.all([
    base.movimentos.toArray(),
    base.categorias.toArray(),
    base.ciclos.toArray(),
    base.saldos.toArray(),
    base.regras.toArray(),
    lerMetas(base),
    base.importacoes.orderBy('feitaEm').toArray(),
    base.definicoes.get('regrasRevistas'),
    base.poupancas.toArray(),
    base.controlos.toArray(),
    base.planos.toArray(),
    base.definicoes.get('ultimaAlteracao'),
    base.definicoes.get('ultimaCopia'),
  ])
  const porInicio = ordenarCiclos(ciclos)
  movimentos.sort((a, b) => (a.data === b.data ? b.ordem - a.ordem : a.data < b.data ? 1 : -1))
  return {
    movimentos, categorias, ciclos: porInicio, regras, metas, importacoes, poupancas, controlos, planos,
    // A base de dados devolve-os por ordem alfabética; o primeiro tem de ser o saldo de partida.
    saldos: porInicio.flatMap((c) => saldos.filter((s) => s.ciclo === c.etiqueta)),
    regrasRevistas: revistas !== undefined,
    /** Data e hora em ISO. Dados gravados antes de haver registo usam a última importação. */
    ultimaAlteracao: alteracao?.chave === 'ultimaAlteracao' ? alteracao.valor : importacoes.at(-1)?.feitaEm ?? null,
    ultimaCopia: copia?.chave === 'ultimaCopia' ? copia.valor : null,
  }
}

export type Dados = Awaited<ReturnType<typeof lerTudo>>

export function useDados(): Dados | { erro: string } | undefined {
  return useLiveQuery(() => lerTudo().catch((e: unknown) => ({ erro: e instanceof Error ? e.message : String(e) })), [])
}
