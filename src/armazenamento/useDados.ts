import { useLiveQuery } from 'dexie-react-hooks'
import { ordenarCiclos } from '../calculo/ciclos.ts'
import { bd, lerMetas } from './bd.ts'

/** Todos os dados da app. Qualquer alteração na base de dados atualiza logo todos os ecrãs. */
async function lerTudo() {
  const [movimentos, categorias, ciclos, saldos, regras, metas, importacao, revistas] = await Promise.all([
    bd.movimentos.toArray(),
    bd.categorias.toArray(),
    bd.ciclos.toArray(),
    bd.saldos.toArray(),
    bd.regras.toArray(),
    lerMetas(),
    bd.importacoes.orderBy('feitaEm').first(),
    bd.definicoes.get('regrasRevistas'),
  ])
  movimentos.sort((a, b) => (a.data === b.data ? b.ordem - a.ordem : a.data < b.data ? 1 : -1))
  return { movimentos, categorias, ciclos: ordenarCiclos(ciclos), saldos, regras, metas, importacao, regrasRevistas: revistas !== undefined }
}

export type Dados = Awaited<ReturnType<typeof lerTudo>>

export function useDados(): Dados | { erro: string } | undefined {
  return useLiveQuery(() => lerTudo().catch((e: unknown) => ({ erro: e instanceof Error ? e.message : String(e) })), [])
}
