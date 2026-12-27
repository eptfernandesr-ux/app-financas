// Todos os nomes e valores deste ficheiro são inventados.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  abrirNovoCiclo, acrescentarMovimentos, apagarMovimento, BaseDeDados, desfazerImportacao, editarMovimento, gravarPlano, guardarRegras, type Movimento,
} from '../src/armazenamento/bd.ts'
import { lerTudo } from '../src/armazenamento/useDados.ts'
import { procurarOrdenado } from '../src/calculo/ordenado.ts'
import { lerBpi, lerColado, lerExtrato, lerRevolutCsv, lerRevolutPdf, type Extrato, type LinhaExtrato } from '../src/importacao/extratos.ts'
import { planear, saldosDeControlo, type EstadoApp } from '../src/importacao/plano.ts'
import { classificar, proporRegras, type Regra } from '../src/importacao/regras.ts'
import { lerTexto, normalizar } from '../src/importacao/textos.ts'
import { criarXlsx } from './excelInventado.ts'

const BPI = 'BPI conjunta'
const REVOLUT = 'Revolut'

// ---------- Ajudas ----------

type LinhaBpi = [data: string, valor: string, descricao: string, montante: number, saldo: number]
const xlsxBpi = (linhas: LinhaBpi[]) => criarXlsx({
  Movimentos: Object.fromEntries([
    [1, ['Extrato']],
    [5, ['Data Mov.', 'Data Valor', 'Descrição', 'Valor (EUR)', 'Saldo (EUR)']],
    ...linhas.map((l, i) => [6 + i, l]),
  ]),
})

const pedacos = (...l: [number, string][]) => l.map(([x, texto]) => ({ x, texto }))
const CABECALHO = pedacos([43, 'Data de lançamento'], [104, 'Data-Valor'], [166, 'Descrição'], [335, 'Dinheiro retirado'], [417, 'Dinheiro recebido'], [495, 'Saldo'])
const pdf = (corpo: ReturnType<typeof pedacos>[], poupanca: ReturnType<typeof pedacos>[] = []) => lerRevolutPdf('r.pdf', [
  pedacos([43, 'Revolut Bank']), pedacos([400, 'Gerado a 20/03/2030']),
  pedacos([43, 'Operações da conta de 1 de março de 2030 a 20 de março de 2030']), CABECALHO, ...corpo,
  ...(poupanca.length ? [pedacos([43, 'Operações do depósito de 1 de março de 2030 a 20 de março de 2030']), CABECALHO, ...poupanca] : []),
])

const linha = (data: string, original: string, valor: number, mais: Partial<LinhaExtrato> = {}): LinhaExtrato =>
  ({ data, original, valor, outrasDatas: [], pendente: false, arredondamento: false, ...mais })
const extrato = (linhas: LinhaExtrato[], mais: Partial<Extrato> = {}): Extrato => {
  const saldoInicial = mais.saldoInicial ?? 10000
  return {
    origem: 'revolut', ficheiro: 'e.pdf', inicio: '2030-03-01', fim: '2030-03-20', saldoInicial,
    saldoFinal: linhas.reduce((s, l) => s + l.valor, saldoInicial), linhas, poupanca: null, ...mais,
  }
}
let n = 0
const mov = (data: string, descricao: string, valor: number, mais: Partial<Movimento> = {}): Movimento => ({
  id: `m${++n}`, data, conta: REVOLUT, descricao, descricaoOriginal: null, valor, categoria: 'Cafés', tipoManual: null, nota: '',
  classificadoPor: 'historico' as Movimento['classificadoPor'], pendente: false, ordem: n, importacaoId: 'excel', ...mais,
})
const app = (movimentos: Movimento[], mais: Partial<EstadoApp> = {}): EstadoApp => ({
  movimentos, regras: [], poupancas: [],
  saldos: [{ conta: REVOLUT, ciclo: 'mar-30', inicial: 10000, final: 10000 }, { conta: BPI, ciclo: 'mar-30', inicial: 10000, final: 10000 }],
  ...mais,
})
/** A app depois de gravar o plano. */
const aplicar = (antes: EstadoApp, p: ReturnType<typeof planear>): EstadoApp => ({
  ...antes,
  poupancas: [...antes.poupancas, ...p.poupancas],
  movimentos: [
    ...antes.movimentos.filter((m) => !p.removidos.some((r) => r.id === m.id))
      .map((m) => ({ ...m, ...p.alterados.find((a) => a.id === m.id)?.depois })),
    ...p.novos,
  ],
})
const regra = (texto: string, categoria: string, mais: Partial<Regra> = {}): Regra =>
  ({ id: normalizar(texto), texto, categoria, sentido: null, valorMin: null, valorMax: null, ...mais })

// ---------- Leitura ----------

describe('extrato do BPI', () => {
  const linhas: LinhaBpi[] = [
    ['04/03/2030', '03/03/2030', '02/03 COMPRA ELEC 1234567/89 LOJA VERDE          PORTO', -12.34, 87.16],
    ['03/03/2030', '03/03/2030', 'COMISSAO MENSAL FEV 2030', -0.5, 99.5],
  ]
  it('lê do mais antigo para o mais recente e guarda a outra data', () => {
    const e = lerBpi('b.xlsx', xlsxBpi(linhas))
    expect(e).toMatchObject({ inicio: '2030-03-03', fim: '2030-03-04', saldoInicial: 10000, saldoFinal: 8716 })
    expect(e.linhas[1]).toMatchObject({ data: '2030-03-04', valor: -1234, outrasDatas: ['2030-03-03', '2030-03-02'] })
  })
  it('recusa um ficheiro em que o saldo não bate certo', () => {
    expect(() => lerBpi('b.xlsx', xlsxBpi([linhas[0]!, ['03/03/2030', '03/03/2030', 'X', -0.5, 98]]))).toThrow('Nada foi importado')
  })
  it('recusa ficheiros que não são extratos', async () => {
    expect(() => lerBpi('x.xlsx', criarXlsx({ Folha: { 1: ['x'] } }))).toThrow('não é um extrato')
    await expect(lerExtrato('x.txt', new Uint8Array([1, 2, 3, 4]))).rejects.toThrow('Não reconheço')
  })
})

describe('extrato do Revolut', () => {
  it('lê entradas, saídas, pendentes, detalhes e a poupança à parte', () => {
    const e = pdf([
      pedacos([43, '02/03/2030'], [104, '03/03/2030'], [166, 'Loja Azul'], [335, '5,25€'], [495, '94,75€']),
      pedacos([166, 'Para: Loja Azul, Porto']),
      pedacos([43, '04/03/2030'], [104, '04/03/2030'], [166, 'Carregamento'], [417, '10,00€'], [495, '104,75€']),
      pedacos([43, '19/03/2030'], [166, 'Café Lua'], [335, '1,00€'], [495, '103,75€']),
    ], [pedacos([43, '04/03/2030'], [104, '04/03/2030'], [166, 'Depósito'], [417, '2,00€'], [495, '52,00€'])])
    expect(e).toMatchObject({ inicio: '2030-03-01', fim: '2030-03-20', saldoInicial: 10000, saldoFinal: 10375, poupanca: { data: '2030-03-20', saldo: 5200 } })
    expect(e.linhas.map((l) => [l.valor, l.pendente])).toEqual([[-525, false], [1000, false], [-100, true]])
    expect(e.linhas[0]).toMatchObject({ outrasDatas: ['2030-03-03'], original: 'Loja Azul · Para: Loja Azul, Porto' })
  })
  it('recusa se faltar um movimento', () => {
    expect(() => pdf([
      pedacos([43, '02/03/2030'], [104, '02/03/2030'], [166, 'A'], [335, '5,00€'], [495, '95,00€']),
      pedacos([43, '03/03/2030'], [104, '03/03/2030'], [166, 'B'], [335, '5,00€'], [495, '80,00€']),
    ])).toThrow('Nada foi importado')
  })
  it('lê o CSV, com comissões e sem os recusados', () => {
    const e = lerRevolutCsv('r.csv', [
      'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
      'CARD_PAYMENT,Current,2030-03-02 10:00:00,2030-03-03 09:00:00,"Loja, Azul",-5.00,0.50,EUR,COMPLETED,94.50',
      'CARD_PAYMENT,Current,2030-03-04 10:00:00,,Recusado,-9.00,0.00,EUR,REVERTED,',
      'TOPUP,Current,2030-03-05 10:00:00,2030-03-05 10:00:00,Carregamento,10.00,0.00,EUR,COMPLETED,104.50',
    ].join('\r\n'))
    expect(e).toMatchObject({ saldoInicial: 10000, saldoFinal: 10450 })
    expect(e.linhas.map((l) => l.valor)).toEqual([-550, 1000])
  })
})

it('transforma textos do banco em nomes legíveis', () => {
  expect(lerTexto('02/03 COMPRA ELEC 1234567/89 LOJA VERDE          PORTO')).toEqual({ titulo: 'Loja Verde', chave: 'LOJA VERDE' })
  expect(lerTexto('Payment · Para: +351000000001').chave).toBe('+351000000001')
  expect(lerTexto('Loja Azul ·').titulo).toBe('Loja Azul')
})

describe('texto colado', () => {
  it('lê datas, valores e sinais, e diz o que não percebeu', () => {
    const r = lerColado('12/12 Loja Verde 23,40\n01/03/2030 Devolução +1.234,56 €\n5/1 Café 2 1,20\nisto não é nada\n31/02 X 1,00', '2030-03-10')
    expect(r.map((l) => l.movimento)).toEqual([
      { data: '2029-12-12', descricao: 'Loja Verde', valor: -2340 },
      { data: '2030-03-01', descricao: 'Devolução', valor: 123456 },
      { data: '2030-01-05', descricao: 'Café 2', valor: -120 },
      null, null,
    ])
  })
})

// ---------- Repetidos ----------

describe('repetidos', () => {
  const portagens = extrato([linha('2030-03-02', 'Portagem ·', -25), linha('2030-03-02', 'Portagem ·', -25), linha('2030-03-05', 'Loja Azul ·', -500)])

  it('importar duas vezes o mesmo extrato acrescenta 0', () => {
    const p = planear([portagens], app([]))
    expect(p.novos).toHaveLength(3)
    const segunda = planear([portagens], aplicar(app([]), p))
    expect(segunda).toMatchObject({ novos: [], alterados: [], removidos: [], duvidas: [], repetidos: 3 })
  })
  it('o mesmo ficheiro escolhido duas vezes ao mesmo tempo também', () => {
    expect(planear([portagens, portagens], app([])).novos).toHaveLength(3)
  })
  it('conta ocorrências: o extrato tem dois iguais e a app um, acrescenta um', () => {
    const p = planear([portagens], app([mov('2030-03-02', 'Portagem', -25)]))
    expect(p.repetidos).toBe(1)
    expect(p.novos.map((m) => m.valor).sort()).toEqual([-25, -500])
  })
  it('reconhece descrições reescritas no Excel e guarda o texto original', () => {
    const p = planear([extrato([linha('2030-03-05', 'LOJA AZ 123 ·', -500)])], app([mov('2030-03-05', 'Prenda da Ana', -500)]))
    expect(p).toMatchObject({ novos: [], repetidos: 1 })
    expect(p.alterados[0]!.depois).toEqual({ descricaoOriginal: 'LOJA AZ 123 ·' })
  })
  it('pergunta quando só a data é diferente e respeita a resposta', () => {
    const e = extrato([linha('2030-03-07', 'Loja Azul ·', -500)])
    const estado = app([mov('2030-03-05', 'Prenda da Ana', -500)])
    const p = planear([e], estado)
    expect(p.duvidas).toHaveLength(1)
    expect(p.novos).toHaveLength(0)
    expect(planear([e], estado, new Map([[p.duvidas[0]!.id, 'novo']])).novos).toHaveLength(1)
  })
  it('aceita a outra data do extrato e duas linhas juntas numa só', () => {
    const e = extrato([
      linha('2030-03-04', 'Loja Azul ·', -700, { outrasDatas: ['2030-03-02'] }),
      linha('2030-03-09', 'COMISSAO', -499), linha('2030-03-09', 'IMPOSTO', -20),
    ])
    const p = planear([e], app([mov('2030-03-02', 'Loja Azul', -700), mov('2030-03-09', 'Comissão e imposto', -519)]))
    expect(p).toMatchObject({ novos: [], duvidas: [], repetidos: 1, jaSomados: 2 })
  })
  it('não conta outra vez os arredondamentos que o Excel somou', () => {
    const a = (d: string, v: number) => linha(d, 'Para EUR Poupança ·', v, { arredondamento: true })
    const e = extrato([a('2030-03-02', -10), a('2030-03-03', -20), a('2030-03-10', -30)])
    const p = planear([e], app([mov('2030-03-03', 'Arredondamentos (2 movimentos)', -30)]))
    expect(p.jaSomados).toBe(2)
    expect(p.novos.map((m) => m.valor)).toEqual([-30])
    expect(p.reconciliacoes[0]).toMatchObject({ app: 9940, extrato: 9940 })
  })
})

describe('pendentes', () => {
  const pendente = extrato([linha('2030-03-18', 'Café Lua · Para: Café Lua', -100, { pendente: true })])
  const depois = aplicar(app([]), planear([pendente], app([])))

  it('passa a definitivo sem duplicar, mesmo com outra data', () => {
    const p = planear([extrato([linha('2030-03-19', 'Café Lua · Para: Café Lua', -100)])], depois)
    expect(p.novos).toHaveLength(0)
    expect(p.confirmados[0]).toMatchObject({ pendente: false, data: '2030-03-19' })
  })
  it('mantém a categoria corrigida à mão', () => {
    const corrigido = { ...depois, movimentos: depois.movimentos.map((m) => ({ ...m, categoria: 'Prendas', classificadoPor: 'manual' as const })) }
    const final = aplicar(corrigido, planear([extrato([linha('2030-03-19', 'Café Lua · Para: Café Lua', -110)])], corrigido))
    expect(final.movimentos.filter((m) => m.categoria === 'Prendas').length).toBeLessThanOrEqual(1)
    const mesmoDia = aplicar(corrigido, planear([extrato([linha('2030-03-18', 'Café Lua · Para: Café Lua', -110)])], corrigido))
    expect(mesmoDia.movimentos).toMatchObject([{ categoria: 'Prendas', valor: -110 }])
  })
  it('sai da app se o extrato mais recente já não o mostra', () => {
    const p = planear([extrato([linha('2030-03-19', 'Outra ·', -300)])], depois)
    expect(p.removidos).toHaveLength(1)
    expect(p.reconciliacoes[0]!.app).toBe(p.reconciliacoes[0]!.extrato)
  })
})

describe('saldos', () => {
  it('mostra a diferença e os movimentos que a explicam, sem criar acertos', () => {
    const p = planear([extrato([linha('2030-03-05', 'Loja ·', -500)])], app([mov('2030-03-06', 'A mais', -75)]))
    expect(p.reconciliacoes[0]).toMatchObject({ extrato: 9500, app: 9425 })
    expect(p.reconciliacoes[0]!.semPar.map((m) => m.descricao)).toEqual(['A mais'])
    expect(p.novos).toHaveLength(1)
  })
  it('avisa se houver um intervalo sem dados', () => {
    const p = planear([extrato([linha('2030-03-05', 'Loja ·', -500)], { saldoInicial: 9000 })], app([mov('2030-02-10', 'Antigo', -100)]))
    expect(p.avisos[0]).toContain('intervalo sem dados entre 10/02/2030 e 01/03/2030')
  })
  it('atualiza o saldo da poupança só com datas mais recentes', () => {
    const poupancas = [{ conta: 'Poupança Revolut', data: '2030-03-10', saldo: 5000 }]
    const e = extrato([linha('2030-03-05', 'Loja ·', -500)], { poupanca: { data: '2030-03-20', saldo: 5200 } })
    expect(planear([e], app([], { poupancas })).poupancas).toMatchObject([{ conta: 'Poupança Revolut', saldo: 5200 }])
    expect(planear([{ ...e, poupanca: { data: '2030-03-01', saldo: 1 } }], app([], { poupancas })).poupancas).toEqual([])
  })
  it('completa os saldos dos ciclos com os dos extratos', () => {
    const p = planear([extrato([linha('2030-03-05', 'Loja ·', -500)])], app([]))
    const r = saldosDeControlo([{ etiqueta: 'mar-30', inicio: '2030-02-22', fim: null }], app([]).saldos, p.controlos, [{ id: p.importacaoId }], new Map())
    expect(r.find((s) => s.conta === REVOLUT)).toMatchObject({ inicial: 10000, final: 9500, ate: '2030-03-20' })
  })
})

describe('regras nos extratos', () => {
  const m = (original: string, valor = -500) => ({ conta: REVOLUT, valor, descricao: 'x', descricaoOriginal: original })
  it('ganha o texto mais longo e um empate fica por classificar', () => {
    expect(classificar(m('Loja Azul Café ·'), [regra('Loja Azul', 'Roupa'), regra('Loja Azul Café', 'Cafés')])).toBe('Cafés')
    expect(classificar(m('Loja Azul ·'), [regra('Loja', 'Roupa'), regra('Azul', 'Cafés')])).toBeNull()
  })
  it('respeita sentido, valor e conta', () => {
    expect(classificar(m('Loja ·', 500), [regra('Loja', 'Roupa', { sentido: 'saida' })])).toBeNull()
    expect(classificar(m('Loja ·', -5000), [regra('Loja', 'Roupa', { valorMin: 100, valorMax: 900 })])).toBeNull()
    expect(classificar(m('Loja ·'), [regra('Loja', 'Roupa', { conta: BPI })])).toBeNull()
  })
  it('sem regra não adivinha', () => {
    expect(planear([extrato([linha('2030-03-05', 'Desconhecido ·', -500)])], app([], { regras: [regra('Loja', 'Roupa')] })).novos[0])
      .toMatchObject({ categoria: null, classificadoPor: null })
  })
  it('aprende com o texto do extrato de movimentos já classificados', () => {
    const lista = ['2030-03-01', '2030-03-02'].map((d) => mov(d, 'Reescrito', -500, { categoria: 'Roupa', descricaoOriginal: 'Loja Azul · Para: Loja Azul, Porto' }))
    const { propostas } = proporRegras(lista, [{ nome: 'Roupa', tipo: 'Discricionária' } as never])
    expect(propostas.some((p) => classificar(m('Loja Azul · Para: Loja Azul, Porto'), [p]) === 'Roupa')).toBe(true)
  })
})

// ---------- Gravar e desfazer ----------

describe('gravar e desfazer', () => {
  let base: BaseDeDados
  beforeEach(async () => {
    base = new BaseDeDados('teste-extratos')
    await base.importacoes.add({ id: 'excel', feitaEm: '2020-01-01T00:00:00Z', ficheiro: 'x.xlsx', origem: 'excel' })
    await base.categorias.bulkAdd(['Cafés', 'Prendas', 'Ordenado'].map((nome, ordem) => ({ nome, tipo: nome === 'Ordenado' ? 'Receita' : 'Discricionária', ordem }) as never))
    await base.movimentos.bulkAdd([
      mov('2030-02-22', 'Ordenado', 100000, { categoria: 'Ordenado' }),
      mov('2030-03-05', 'Prenda da Ana', -500),
      mov('2030-03-18', 'Café Lua', -100, { pendente: true, descricaoOriginal: 'Café Lua ·' }),
    ])
    await base.ciclos.add({ etiqueta: 'mar-30', inicio: '2030-02-22', fim: null, nota: '' })
  })
  afterEach(() => base.delete())
  const estado = async (): Promise<EstadoApp> => app(await base.movimentos.toArray(), { poupancas: await base.poupancas.toArray(), regras: await base.regras.toArray() })
  const tudo = async () => Object.fromEntries(await Promise.all(base.tables.map(async (t) => [t.name, (await t.toArray()).filter((x) => x.chave !== 'ultimaAlteracao')])))
  const exemplo = extrato([
    linha('2030-03-05', 'Loja Azul ·', -500), linha('2030-03-15', 'Nova ·', -900), linha('2030-03-20', 'Empresa ·', 101000),
  ], { poupanca: { data: '2030-03-20', saldo: 5200 } })

  it('desfazer deixa tudo exatamente como estava', async () => {
    const antes = await tudo()
    const p = planear([exemplo], await estado())
    expect(await tudo()).toEqual(antes) // a pré-visualização não grava
    await gravarPlano(p, base)
    expect(await base.movimentos.count()).toBe(4)
    await desfazerImportacao(p.importacaoId, base)
    expect(await tudo()).toEqual(antes)
  })
  it('lê os saldos por ordem de data, não alfabética', async () => {
    await base.ciclos.add({ etiqueta: 'abr-30', inicio: '2030-03-20', fim: null, nota: '' })
    await base.saldos.bulkAdd([
      { conta: REVOLUT, ciclo: 'mar-30', inicial: 1, final: 2 }, { conta: REVOLUT, ciclo: 'abr-30', inicial: 2, final: 3 },
    ])
    expect((await lerTudo(base)).saldos.map((s) => s.inicial)).toEqual([1, 2])
  })
  it('desfazer mantém correções feitas a movimentos antigos', async () => {
    const p = planear([exemplo], await estado())
    await gravarPlano(p, base)
    const antigo = (await base.movimentos.filter((m) => m.descricao === 'Prenda da Ana').first())!
    await editarMovimento(antigo.id, { categoria: 'Prendas', tipoManual: null, nota: 'anos' }, null, base)
    await desfazerImportacao(p.importacaoId, base)
    expect(await base.movimentos.get(antigo.id)).toMatchObject({ categoria: 'Prendas', nota: 'anos', descricaoOriginal: null })
  })
  it('só desfaz a mais recente, e nunca o Excel', async () => {
    const p = planear([exemplo], await estado())
    await expect(desfazerImportacao('excel', base)).rejects.toThrow('mais recente')
    await gravarPlano(p, base)
    await expect(desfazerImportacao('excel', base)).rejects.toThrow('mais recente')
  })
  it('não grava nada se os dados mudaram depois da pré-visualização', async () => {
    const p = planear([exemplo], await estado())
    await base.movimentos.update(p.alterados[0]!.id, { descricaoOriginal: 'outro' })
    await expect(gravarPlano(p, base)).rejects.toThrow('mudaram')
    expect(await base.movimentos.count()).toBe(3)
    expect(await base.importacoes.count()).toBe(1)
  })
  it('aprovar regras classifica o que falta e nunca muda o que foi corrigido à mão', async () => {
    await gravarPlano(planear([exemplo], await estado()), base)
    const nova = (await base.movimentos.filter((m) => m.valor === -900).first())!
    await guardarRegras([regra('Nova', 'Cafés')], [], base)
    expect(await base.movimentos.get(nova.id)).toMatchObject({ categoria: 'Cafés', classificadoPor: 'regra' })
    await editarMovimento(nova.id, { categoria: 'Prendas', tipoManual: null, nota: '' }, null, base)
    await guardarRegras([regra('Nova', 'Cafés')], [], base)
    expect(await base.movimentos.get(nova.id)).toMatchObject({ categoria: 'Prendas', classificadoPor: 'manual' })
  })
  it('propõe o ciclo com o ordenado novo e desfaz-o com a importação', async () => {
    const p = planear([exemplo], { ...(await estado()), regras: [regra('Empresa', 'Ordenado')] })
    await gravarPlano(p, base)
    const o = procurarOrdenado(await base.movimentos.toArray(), await base.ciclos.toArray())!
    expect(o).toMatchObject({ data: '2030-03-20', valor: 101000 })
    await abrirNovoCiclo(o, base)
    expect(await base.ciclos.orderBy('inicio').toArray()).toMatchObject([
      { etiqueta: 'mar-30', fim: '2030-03-19' }, { etiqueta: 'abr-30', inicio: '2030-03-20', fim: null },
    ])
    expect(procurarOrdenado(await base.movimentos.toArray(), await base.ciclos.toArray())).toBeNull()
    await desfazerImportacao(p.importacaoId, base)
    expect(await base.ciclos.toArray()).toMatchObject([{ etiqueta: 'mar-30', fim: null }])
  })
  it('um movimento escrito à mão não se repete quando chega no extrato', async () => {
    await acrescentarMovimentos([{ data: '2030-03-15', conta: REVOLUT, descricao: 'Compra', valor: -900, categoria: null, nota: '', classificadoPor: null }], base)
    const p = planear([exemplo], await estado())
    expect(p.novos.map((m) => m.valor)).toEqual([101000])
    const m = (await base.movimentos.filter((x) => x.descricao === 'Compra').first())!
    await apagarMovimento(m.id, base)
    const doExcel = (await base.movimentos.toCollection().first())!
    await expect(apagarMovimento(doExcel.id, base)).rejects.toThrow('escritos por ti')
  })
})
