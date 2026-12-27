import Dexie, { type EntityTable, type Table } from 'dexie'
import { dataValida } from '../calculo/datas.ts'
import { METAS_INICIAIS, type Ciclo, type Metas, type MovimentoCalculo, type Tipo } from '../calculo/tipos.ts'
import type { CategoriaExcel, ConteudoExcel, PlanoInvestimento, SaldoCiclo, SaldoPoupanca } from '../importacao/excel.ts'
import type { Regra } from '../importacao/regras.ts'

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
  /** Desempata movimentos do mesmo dia, pela ordem de origem. */
  ordem: number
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

type Definicao = { chave: 'metas'; valor: Metas } | { chave: 'regrasRevistas'; valor: boolean }

export class BaseDeDados extends Dexie {
  movimentos!: EntityTable<Movimento, 'id'>
  categorias!: EntityTable<CategoriaExcel, 'nome'>
  ciclos!: EntityTable<CicloGuardado, 'etiqueta'>
  importacoes!: EntityTable<Importacao, 'id'>
  definicoes!: Table<Definicao, Definicao['chave']>
  regras!: EntityTable<Regra, 'id'>
  /** Saldos de controlo por conta e ciclo. */
  saldos!: Table<SaldoCiclo, [string, string]>
  /** Histórico dos saldos das poupanças: um registo por atualização. */
  poupancas!: Table<SaldoPoupanca, number>
  planos!: EntityTable<PlanoInvestimento, 'categoria'>

  constructor(nome = 'financas') {
    super(nome)
    this.version(1).stores({
      movimentos: 'id, data, [conta+data+valor], categoria, importacaoId',
      categorias: 'nome',
      ciclos: 'etiqueta, inicio',
      importacoes: 'id, feitaEm',
      definicoes: 'chave',
    })
    this.version(2).stores({
      regras: 'id, categoria',
      saldos: '[conta+ciclo]',
      poupancas: '++, conta, data',
      planos: 'categoria',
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
  const guardadas = await base.definicoes.get('metas')
  return { ...METAS_INICIAIS, ...(guardadas?.chave === 'metas' ? guardadas.valor : {}) }
}

export async function guardarMetas(metas: Metas, base: BaseDeDados = bd): Promise<void> {
  await base.definicoes.put({ chave: 'metas', valor: metas })
}

/** Grava o histórico do Excel inteiro ou nada. Só com a app vazia, para nunca duplicar. */
export async function gravarHistorico(conteudo: ConteudoExcel, ficheiro: string, base: BaseDeDados = bd): Promise<void> {
  const importacao: Importacao = { id: crypto.randomUUID(), feitaEm: new Date().toISOString(), ficheiro, origem: 'excel' }
  const movimentos = conteudo.movimentos.map(({ linha, ...m }): Movimento => ({
    ...m,
    id: crypto.randomUUID(),
    ordem: linha,
    descricaoOriginal: null,
    classificadoPor: m.categoria === null ? null : 'excel',
    pendente: false,
    importacaoId: importacao.id,
  }))
  movimentos.forEach(validarMovimento)
  await base.transaction('rw', base.tables, async () => {
    if ((await base.movimentos.count()) > 0) throw new Error('A app já tem movimentos. Apaga primeiro o histórico importado.')
    await Promise.all(base.tables.map((t) => t.clear()))
    await base.importacoes.add(importacao)
    await base.movimentos.bulkAdd(movimentos)
    await base.categorias.bulkAdd(conteudo.categorias)
    await base.ciclos.bulkAdd(conteudo.ciclos)
    await base.saldos.bulkAdd(conteudo.saldos)
    await base.poupancas.bulkAdd(conteudo.poupancas)
    await base.planos.bulkAdd(conteudo.planos)
    await guardarMetas(conteudo.metas, base)
  })
}

export async function apagarTudo(base: BaseDeDados = bd): Promise<void> {
  await base.transaction('rw', base.tables, async () => {
    await Promise.all(base.tables.map((t) => t.clear()))
  })
}

/** Guarda as escolhas feitas na lista de propostas. As regras que não estavam na lista ficam como estão. */
export async function guardarRegras(aprovadas: readonly Regra[], propostas: readonly string[], base: BaseDeDados = bd): Promise<void> {
  await base.transaction('rw', base.regras, base.definicoes, async () => {
    await base.regras.bulkDelete([...propostas])
    await base.regras.bulkPut([...aprovadas])
    await base.definicoes.put({ chave: 'regrasRevistas', valor: true })
  })
}

export interface Edicao {
  categoria: string | null
  tipoManual: Tipo | null
  nota: string
}

/** Corrige um movimento e, se pedido, cria a regra para os futuros iguais. Tudo ou nada. */
export async function editarMovimento(id: string, edicao: Edicao, regra: Regra | null = null, base: BaseDeDados = bd): Promise<void> {
  await base.transaction('rw', base.movimentos, base.categorias, base.regras, async () => {
    const m = await base.movimentos.get(id)
    if (!m) throw new Error('Este movimento já não existe.')
    const categoria = edicao.categoria === null ? null : await base.categorias.get(edicao.categoria)
    if (categoria === undefined) throw new Error('Esta categoria já não existe.')
    await base.movimentos.update(id, {
      categoria: edicao.categoria,
      // Escolher o mesmo tipo da categoria é o mesmo que não escolher nenhum.
      tipoManual: edicao.tipoManual === categoria?.tipo ? null : edicao.tipoManual,
      nota: edicao.nota.trim(),
      classificadoPor: edicao.categoria === null ? null : edicao.categoria === m.categoria ? m.classificadoPor : 'manual',
    })
    if (regra) await base.regras.put(regra)
  })
}
