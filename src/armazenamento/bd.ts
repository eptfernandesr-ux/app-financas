import Dexie, { type EntityTable, type Table } from 'dexie'
import { abrirCiclo } from '../calculo/ciclos.ts'
import { dataValida } from '../calculo/datas.ts'
import { METAS_INICIAIS, type Ciclo, type Metas, type MovimentoCalculo, type Tipo } from '../calculo/tipos.ts'
import type { CategoriaExcel, ConteudoExcel, PlanoInvestimento, SaldoCiclo, SaldoPoupanca } from '../importacao/excel.ts'
import { classificarPendentes, type Alteracao, type Controlo, type Plano } from '../importacao/plano.ts'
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
  origem: 'excel' | 'extrato'
  /** O que é preciso para desfazer uma importação de extratos. */
  desfazer?: { alterados: Alteracao[]; removidos: Movimento[] }
}

export interface CicloGuardado extends Ciclo {
  nota: string
  /** Movimento do ordenado que abriu o ciclo, quando foi aberto na app. */
  abertoPor?: string
}

type Definicao = { chave: 'metas'; valor: Metas } | { chave: 'regrasRevistas'; valor: boolean }
  /** Data e hora em ISO. */
  | { chave: 'ultimaAlteracao' | 'ultimaCopia'; valor: string }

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
  /** Saldos dos extratos, dia a dia, para conferir os ciclos. */
  controlos!: Table<Controlo, [string, string, string]>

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
    this.version(3).stores({ controlos: '[importacaoId+conta+data], importacaoId' })
  }
}

export const bd = new BaseDeDados()

/** Tudo ou nada, e regista quando os dados mudaram pela última vez. */
async function escrever(base: BaseDeDados, tarefa: () => Promise<void>): Promise<void> {
  await base.transaction('rw', base.tables, async () => {
    await tarefa()
    await base.definicoes.put({ chave: 'ultimaAlteracao', valor: new Date().toISOString() })
  })
}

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
  await escrever(base, async () => { await base.definicoes.put({ chave: 'metas', valor: metas }) })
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
  await escrever(base, async () => {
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

/**
 * Guarda as escolhas feitas na lista de propostas. As regras que não estavam na lista ficam como estão.
 * Aplica-as ao que está por classificar; o que já tem categoria nunca muda.
 */
export async function guardarRegras(aprovadas: readonly Regra[], propostas: readonly string[], base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    await base.regras.bulkDelete([...propostas])
    await base.regras.bulkPut([...aprovadas])
    for (const { id, categoria } of classificarPendentes(await base.movimentos.toArray(), await base.regras.toArray())) {
      await base.movimentos.update(id, { categoria, classificadoPor: 'regra' })
    }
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
  await escrever(base, async () => {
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

// ---------- Extratos ----------

/** Grava uma importação de extratos inteira ou nada. */
export async function gravarPlano(plano: Plano, base: BaseDeDados = bd): Promise<void> {
  plano.novos.forEach(validarMovimento)
  await escrever(base, async () => {
    // Se algo mudou desde a pré-visualização, a comparação já não vale.
    for (const { id, antes } of plano.alterados) {
      const m = await base.movimentos.get(id)
      if (!m || Object.entries(antes).some(([k, v]) => m[k as keyof Movimento] !== v)) {
        throw new Error('Os dados mudaram entretanto. Escolhe os ficheiros outra vez.')
      }
    }
    await base.importacoes.add({
      id: plano.importacaoId,
      feitaEm: new Date().toISOString(),
      ficheiro: plano.ficheiros.join(', '),
      origem: 'extrato',
      desfazer: { alterados: plano.alterados, removidos: plano.removidos },
    })
    for (const { id, depois } of plano.alterados) await base.movimentos.update(id, depois)
    await base.movimentos.bulkDelete(plano.removidos.map((m) => m.id))
    await base.movimentos.bulkAdd(plano.novos)
    await base.controlos.bulkAdd(plano.controlos)
    await base.poupancas.bulkAdd(plano.poupancas)
  })
}

/** Só a mais recente: as seguintes compararam-se com o que ela trouxe. */
export async function desfazerImportacao(id: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    const ultima = await base.importacoes.orderBy('feitaEm').last()
    if (!ultima || ultima.id !== id || !ultima.desfazer) throw new Error('Só dá para desfazer a importação de extratos mais recente.')
    const novos = new Set(await base.movimentos.where('importacaoId').equals(id).primaryKeys())
    for (const c of await base.ciclos.toArray()) if (c.abertoPor && novos.has(c.abertoPor)) await juntarAoAnterior(c, base)
    await base.movimentos.bulkDelete([...novos])
    // Repõe só o que a importação mudou; categorias e notas corrigidas depois ficam.
    for (const { id: m, antes } of ultima.desfazer.alterados) await base.movimentos.update(m, antes)
    await base.movimentos.bulkAdd(ultima.desfazer.removidos)
    await base.controlos.where('importacaoId').equals(id).delete()
    await base.poupancas.filter((p) => p.importacaoId === id).delete()
    await base.importacoes.delete(id)
  })
}

/** Apaga um ciclo aberto na app e devolve os dias dele ao anterior. */
async function juntarAoAnterior(c: CicloGuardado, base: BaseDeDados): Promise<void> {
  const anterior = (await base.ciclos.where('inicio').below(c.inicio).sortBy('inicio')).at(-1)
  if (!anterior) return
  await base.ciclos.delete(c.etiqueta)
  await base.ciclos.update(anterior.etiqueta, { fim: c.fim })
}

/** Fecha o ciclo em curso na véspera do ordenado e abre o seguinte. Sem `id`, a data foi escrita à mão. */
export async function abrirNovoCiclo(ordenado: { id?: string; data: string }, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    const lista = abrirCiclo(await base.ciclos.toArray(), ordenado.data)
    const anterior = lista.at(-2)
    if (anterior) await base.ciclos.update(anterior.etiqueta, { fim: anterior.fim })
    await base.ciclos.add({ ...lista.at(-1)!, nota: '', ...(ordenado.id ? { abertoPor: ordenado.id } : {}) })
  })
}

export type NovoManual = Pick<Movimento, 'data' | 'conta' | 'descricao' | 'valor' | 'categoria' | 'nota' | 'classificadoPor'>

/** Movimentos escritos ou colados pelo utilizador. */
export async function acrescentarMovimentos(lista: readonly NovoManual[], base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    let ordem = (await base.movimentos.toArray()).reduce((m, x) => Math.max(m, x.ordem), 0)
    const novos = lista.map((m): Movimento => ({
      ...m, id: crypto.randomUUID(), descricaoOriginal: null, tipoManual: null, pendente: false, ordem: ++ordem, importacaoId: null,
    }))
    novos.forEach(validarMovimento)
    await base.movimentos.bulkAdd(novos)
  })
}

/** Só os escritos à mão: os dos extratos voltariam na importação seguinte e estragariam os saldos. */
export const podeApagar = (m: Movimento) => m.importacaoId === null && m.descricaoOriginal === null

export async function apagarMovimento(id: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    const m = await base.movimentos.get(id)
    if (!m || !podeApagar(m)) throw new Error('Só se apagam movimentos escritos por ti.')
    await base.movimentos.delete(id)
  })
}

// ---------- Ciclos, categorias e regras ----------

export async function guardarNotaCiclo(etiqueta: string, nota: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => { await base.ciclos.update(etiqueta, { nota: nota.trim() }) })
}

/** Só o último, e só se foi aberto na app: os do Excel têm saldos de controlo que ficariam sem ciclo. */
export const podeAnularCiclo = (etiqueta: string, ciclos: readonly CicloGuardado[], saldos: readonly SaldoCiclo[]) =>
  ciclos.length > 1 && ciclos.every((c) => c.etiqueta === etiqueta || c.inicio < ciclos.find((x) => x.etiqueta === etiqueta)!.inicio) &&
  !saldos.some((s) => s.ciclo === etiqueta)

export async function anularCiclo(etiqueta: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    const ciclos = await base.ciclos.toArray()
    const c = ciclos.find((x) => x.etiqueta === etiqueta)
    if (!c || !podeAnularCiclo(etiqueta, ciclos, await base.saldos.toArray())) throw new Error('Só dá para anular o último ciclo, se foi aberto na app.')
    await juntarAoAnterior(c, base)
  })
}

export async function apagarRegra(id: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => { await base.regras.delete(id) })
}

export async function mudarTipoCategoria(nome: string, tipo: Tipo, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => { await base.categorias.update(nome, { tipo }) })
}

async function nomeLivre(nome: string, base: BaseDeDados, excepto = ''): Promise<string> {
  const limpo = nome.trim().replace(/\s+/g, ' ')
  if (!limpo) throw new Error('Escreve o nome da categoria.')
  const igual = (await base.categorias.toArray()).find((c) => c.nome !== excepto && c.nome.toLocaleLowerCase('pt') === limpo.toLocaleLowerCase('pt'))
  if (igual) throw new Error(`Já existe a categoria "${igual.nome}".`)
  return limpo
}

export async function acrescentarCategoria(nome: string, tipo: Tipo, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => { await base.categorias.add({ nome: await nomeLivre(nome, base), tipo, exemplos: '' }) })
}

/** Muda o nome em todo o lado: movimentos, regras, planos e o que ficou guardado para desfazer. */
export async function renomearCategoria(antigo: string, novo: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    const c = await base.categorias.get(antigo)
    if (!c) throw new Error('Esta categoria já não existe.')
    const nome = await nomeLivre(novo, base, antigo)
    if (nome === antigo) return
    await base.categorias.delete(antigo)
    await base.categorias.add({ ...c, nome })
    await base.movimentos.where('categoria').equals(antigo).modify({ categoria: nome })
    await base.regras.where('categoria').equals(antigo).modify({ categoria: nome })
    const plano = await base.planos.get(antigo)
    if (plano) {
      await base.planos.delete(antigo)
      await base.planos.add({ ...plano, categoria: nome })
    }
    await base.importacoes.toCollection().modify((i) => {
      for (const m of i.desfazer?.removidos ?? []) if (m.categoria === antigo) m.categoria = nome
    })
  })
}

/** Só se nada a usar, para nenhum movimento ficar sem categoria. */
export async function apagarCategoria(nome: string, base: BaseDeDados = bd): Promise<void> {
  await escrever(base, async () => {
    const usos = (await base.movimentos.where('categoria').equals(nome).count()) + (await base.regras.where('categoria').equals(nome).count()) +
      ((await base.planos.get(nome)) ? 1 : 0) + (await base.importacoes.filter((i) => !!i.desfazer?.removidos.some((m) => m.categoria === nome)).count())
    if (usos > 0) throw new Error('Esta categoria está a ser usada em movimentos, regras ou planos. Muda-os primeiro.')
    await base.categorias.delete(nome)
  })
}

// ---------- Poupança e investimentos ----------

/** Junta um saldo ao histórico. No mesmo dia, corrige o que lá estava escrito. */
export async function guardarSaldoPoupanca(conta: string, data: string, saldo: number, base: BaseDeDados = bd): Promise<void> {
  if (!dataValida(data) || !Number.isSafeInteger(saldo)) throw new Error('A data ou o saldo não são válidos.')
  await escrever(base, async () => {
    // Apagar e juntar no fim: no mesmo dia vale sempre o último a ser gravado.
    await base.poupancas.filter((p) => p.conta === conta && p.data === data && !p.importacaoId).delete()
    await base.poupancas.add({ conta, data, saldo })
  })
}

export async function guardarPlanoInvestimento(plano: PlanoInvestimento, base: BaseDeDados = bd): Promise<void> {
  const { rentabilidade: r, valorMercado, aporteMensal, data } = plano
  if ([valorMercado, aporteMensal].some((v) => v !== null && (!Number.isSafeInteger(v) || v < 0))) throw new Error('Os valores não podem ser negativos.')
  if (r !== null && !(r > -1)) throw new Error('A rentabilidade tem de ser superior a −100%.')
  if (data !== null && !dataValida(data)) throw new Error('A data não é válida.')
  await escrever(base, async () => { await base.planos.put(plano) })
}

/** Regista que se fez uma cópia. Não conta como alteração dos dados. */
export async function registarCopia(quando: string, base: BaseDeDados = bd): Promise<void> {
  await base.definicoes.put({ chave: 'ultimaCopia', valor: quando })
}
