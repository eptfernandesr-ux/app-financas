import Dexie, { type EntityTable } from 'dexie'
import { dataValida } from '../calculo/datas.ts'
import { METAS_INICIAIS, type Categoria, type Ciclo, type Metas, type MovimentoCalculo } from '../calculo/tipos.ts'

export interface Movimento extends MovimentoCalculo {
  id: string
  /** Descrição mostrada; pode ter sido reescrita. */
  descricao: string
  /** Texto tal como vem no extrato. `null` no histórico do Excel, onde se perdeu. */
  descricaoOriginal: string | null
  nota: string
  /** Quem decidiu a categoria. `manual` nunca é substituída por uma regra. */
  classificadoPor: 'excel' | 'regra' | 'manual' | null
  pendente: boolean
  /** `null` quando foi acrescentado à mão. */
  importacaoId: string | null
}

export interface Importacao {
  id: string
  /** Data e hora em ISO. */
  feitaEm: string
  ficheiro: string
  origem: 'excel' | 'bpi' | 'revolut'
}

export interface CicloGuardado extends Ciclo {
  nota: string
}

interface Definicao {
  chave: 'metas'
  valor: Metas
}

export class BaseDeDados extends Dexie {
  movimentos!: EntityTable<Movimento, 'id'>
  categorias!: EntityTable<Categoria, 'nome'>
  ciclos!: EntityTable<CicloGuardado, 'etiqueta'>
  importacoes!: EntityTable<Importacao, 'id'>
  definicoes!: EntityTable<Definicao, 'chave'>

  constructor(nome = 'financas') {
    super(nome)
    this.version(1).stores({
      movimentos: 'id, data, [conta+data+valor], categoria, importacaoId',
      categorias: 'nome',
      ciclos: 'etiqueta, inicio',
      importacoes: 'id, feitaEm',
      definicoes: 'chave',
    })
  }
}

export const bd = new BaseDeDados()

/** Recusa valores que estragariam as contas antes de chegarem à base de dados. */
export function validarMovimento(m: Movimento): void {
  if (!Number.isSafeInteger(m.valor)) throw new Error(`Valor não está em cêntimos inteiros: ${m.descricao}`)
  if (!dataValida(m.data)) throw new Error(`Data inválida: ${m.descricao}`)
}

export async function lerMetas(base: BaseDeDados = bd): Promise<Metas> {
  return { ...METAS_INICIAIS, ...(await base.definicoes.get('metas'))?.valor }
}

export async function guardarMetas(metas: Metas, base: BaseDeDados = bd): Promise<void> {
  await base.definicoes.put({ chave: 'metas', valor: metas })
}

/** Grava uma importação inteira ou nada. */
export async function gravarImportacao(
  importacao: Importacao,
  movimentos: readonly Movimento[],
  base: BaseDeDados = bd,
): Promise<void> {
  for (const m of movimentos) {
    validarMovimento(m)
    if (m.importacaoId !== importacao.id) throw new Error('Movimento de outra importação.')
  }
  await base.transaction('rw', base.importacoes, base.movimentos, async () => {
    await base.importacoes.add(importacao)
    await base.movimentos.bulkAdd([...movimentos])
  })
}
