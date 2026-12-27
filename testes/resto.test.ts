// Todos os nomes e valores deste ficheiro são inventados.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  abrirNovoCiclo, acrescentarCategoria, anularCiclo, apagarCategoria, apagarTudo, BaseDeDados, gravarHistorico, guardarMetas, guardarNotaCiclo, guardarPlanoInvestimento,
  guardarRegras, guardarSaldoPoupanca, mudarTipoCategoria, registarCopia, renomearCategoria,
} from '../src/armazenamento/bd.ts'
import { criarCopia, diasDesdeCopia, escreverCopia, estaCifrada, lerCopia, restaurarCopia } from '../src/armazenamento/copia.ts'
import { lerTudo } from '../src/armazenamento/useDados.ts'
import { lerPercentagem, textoPercentagem, textoValor } from '../src/calculo/dinheiro.ts'
import { folhasParaExportar } from '../src/calculo/exportar.ts'
import { montarPainel } from '../src/calculo/painel.ts'
import { contasPoupanca, resumirPlano, transferenciasBpiRevolut } from '../src/calculo/poupanca.ts'
import { METAS_INICIAIS, type Ciclo } from '../src/calculo/tipos.ts'
import { criarXlsx } from '../src/ficheiros/criarXlsx.ts'
import { lerXlsx } from '../src/ficheiros/xlsx.ts'
import { lerGestor } from '../src/importacao/excel.ts'
import { criarXlsx as excelInventado, folhasExemplo } from './excelInventado.ts'

const CICLOS: Ciclo[] = [
  { etiqueta: 'jan-30', inicio: '2029-12-22', fim: '2030-01-22' },
  { etiqueta: 'fev-30', inicio: '2030-01-23', fim: '2030-02-21' },
  { etiqueta: 'mar-30', inicio: '2030-02-22', fim: '2030-03-21' },
  { etiqueta: 'abr-30', inicio: '2030-03-22', fim: '2030-04-21' },
  { etiqueta: 'mai-30', inicio: '2030-04-22', fim: null },
]

describe('poupança', () => {
  it('usa o saldo mais recente e, no mesmo dia, o último gravado', () => {
    const c = contasPoupanca([
      { conta: 'A', data: '2030-02-01', saldo: 300 }, { conta: 'A', data: '2030-01-01', saldo: 100 },
      { conta: 'A', data: '2030-02-01', saldo: 350 }, { conta: 'B', data: null, saldo: 900 },
    ])
    expect(c.map((x) => [x.conta, x.atual.saldo, x.historico.length])).toEqual([['B', 900, 1], ['A', 350, 2]])
  })
  it('faz a média das transferências nos últimos 3 ciclos completos, só pelo lado do BPI', () => {
    const cat = [{ nome: 'BPI para Revolut', tipo: 'Interno' as const }]
    const t = (data: string, valor: number, conta = 'BPI') => ({ data, valor, conta, categoria: 'BPI para Revolut' })
    const r = transferenciasBpiRevolut([
      t('2029-12-25', -99999), t('2030-01-25', -100), t('2030-02-25', -200), t('2030-02-25', 200, 'Revolut'), t('2030-03-25', -600), t('2030-04-25', -5000),
    ], cat, CICLOS)
    expect(r.ultimos.map((l) => l.valor)).toEqual([100, 200, 600])
    expect(r.media).toBe(300)
  })
})

describe('investimentos', () => {
  it('calcula aportes, total investido, ganho e o que entrou depois do valor', () => {
    const movimentos = [
      { data: '2030-02-25', conta: 'BPI', valor: -10000, categoria: 'Plano' }, { data: '2030-04-25', conta: 'BPI', valor: -10000, categoria: 'Plano' },
    ]
    const { porCiclo } = montarPainel({ movimentos, categorias: [{ nome: 'Plano', tipo: 'Poupança/Invest.' }], ciclos: CICLOS, metas: METAS_INICIAIS }, { modo: 'todos' })
    const r = resumirPlano({ categoria: 'Plano', aporteMensal: 10000, valorMercado: 110000, data: '2030-03-01', rentabilidade: 0.1 }, porCiclo, movimentos)
    expect(r).toMatchObject({ totalAportado: 20000, investido: 100000, maisValia: 10000, depoisDoValor: 10000 })
    expect(r.aportes.map((a) => a.valor)).toEqual([0, 0, 10000, 0, 10000])
    expect(resumirPlano({ categoria: 'Plano', aporteMensal: null, valorMercado: null, data: null, rentabilidade: null }, porCiclo, movimentos).investido).toBeNull()
  })
})

it('lê e escreve percentagens e valores nos formulários', () => {
  expect([lerPercentagem('20'), lerPercentagem('13,96%'), lerPercentagem('−7,1'), lerPercentagem('x')]).toEqual([0.2, 0.1396, -0.071, null])
  expect([textoPercentagem(0.2), textoPercentagem(0.205), textoPercentagem(-0.071), textoPercentagem(0), textoPercentagem(1)]).toEqual(['20', '20,5', '-7,1', '0', '100'])
  expect([textoValor(123405), textoValor(null)]).toEqual(['1234,05', ''])
})

describe('com dados', () => {
  let base: BaseDeDados
  beforeEach(async () => {
    base = new BaseDeDados('teste-resto')
    await gravarHistorico(lerGestor(excelInventado(folhasExemplo())), 'exemplo.xlsx', base)
  })
  afterEach(() => base.delete())
  const tudo = async () => Object.fromEntries(await Promise.all(base.tables.map(async (t) => [t.name, (await t.toArray()).filter((x) => x.chave !== 'ultimaCopia')])))
  const regra = { id: 'loja', texto: 'Loja', categoria: 'Mercearia', sentido: null, valorMin: null, valorMax: null }

  // ---------- Definições ----------

  it('atualiza saldos com histórico e corrige o do mesmo dia', async () => {
    await guardarSaldoPoupanca('Mealheiro', '2030-03-01', 100, base)
    await guardarSaldoPoupanca('Mealheiro', '2030-03-01', 200, base)
    expect(contasPoupanca((await lerTudo(base)).poupancas)[0]!.historico.map((r) => r.saldo)).toEqual([200, 50050])
    await expect(guardarSaldoPoupanca('Mealheiro', '2030-02-30', 1, base)).rejects.toThrow('válidos')
  })
  it('guarda o plano e recusa uma rentabilidade impossível', async () => {
    const p = { categoria: 'Mercearia', aporteMensal: 15000, valorMercado: 1, data: '2030-03-01', rentabilidade: -0.5 }
    await guardarPlanoInvestimento(p, base)
    expect((await lerTudo(base)).planos).toEqual([p])
    await expect(guardarPlanoInvestimento({ ...p, rentabilidade: -1 }, base)).rejects.toThrow('rentabilidade')
  })
  it('mudar o tipo de uma categoria muda logo as contas', async () => {
    const despesas = async () => montarPainel(await lerTudo(base), { modo: 'todos' }).resumo.despesasCorrentes
    const antes = await despesas()
    await mudarTipoCategoria('Mercearia', 'Interno', base)
    expect(await despesas()).toBeLessThan(antes)
  })
  it('renomear leva atrás movimentos, regras e planos, sem mudar totais', async () => {
    await guardarRegras([regra], [], base)
    const antes = montarPainel(await lerTudo(base), { modo: 'todos' }).resumo
    await renomearCategoria('Mercearia', '  Compras  da casa ', base)
    const d = await lerTudo(base)
    expect(montarPainel(d, { modo: 'todos' }).resumo).toEqual(antes)
    expect(d.movimentos.some((m) => m.categoria === 'Mercearia')).toBe(false)
    expect([d.regras[0]!.categoria, d.planos[0]!.categoria]).toEqual(['Compras da casa', 'Compras da casa'])
    await expect(renomearCategoria('Compras da casa', 'cafés', base)).rejects.toThrow('Já existe')
  })
  it('só apaga categorias que nada usa', async () => {
    await acrescentarCategoria('Nova', 'Fixa', base)
    await expect(acrescentarCategoria('nova', 'Fixa', base)).rejects.toThrow('Já existe')
    await apagarCategoria('Nova', base)
    await expect(apagarCategoria('Mercearia', base)).rejects.toThrow('usada')
  })
  it('abre um ciclo à mão, anula-o, e nunca anula os do Excel', async () => {
    const antes = await base.ciclos.toArray()
    await abrirNovoCiclo({ data: '2030-03-22' }, base)
    expect((await lerTudo(base)).ciclos.at(-1)).toEqual({ etiqueta: 'abr-30', inicio: '2030-03-22', fim: null, nota: '' })
    await anularCiclo('abr-30', base)
    expect(await base.ciclos.toArray()).toEqual(antes)
    await expect(anularCiclo('mar-30', base)).rejects.toThrow('último ciclo')
  })

  // ---------- Cópia ----------

  it('exportar, apagar e restaurar devolve exatamente os mesmos dados', async () => {
    await guardarRegras([regra], [], base)
    await guardarMetas({ ...METAS_INICIAIS, despesas: 0.25 }, base)
    await guardarNotaCiclo('mar-30', 'Cartão: 12 €\ncom acentos ✓', base)
    await guardarSaldoPoupanca('Mealheiro', '2030-03-01', 100, base)
    const antes = await tudo()
    for (const palavra of ['', 'segredo inventado']) {
      const ficheiro = await escreverCopia(await criarCopia(base), palavra)
      expect(estaCifrada(ficheiro)).toBe(palavra !== '')
      await apagarTudo(base)
      const copia = await lerCopia(ficheiro, palavra, base)
      await restaurarCopia(copia, base)
      expect(await tudo()).toEqual(antes)
      expect((await lerTudo(base)).ultimaCopia).toBe(copia.criadaEm)
    }
  })
  it('a cópia protegida não se lê, nem com a palavra errada nem alterada', async () => {
    const f = await escreverCopia(await criarCopia(base), 'segredo inventado')
    expect(new TextDecoder().decode(f)).not.toContain('Loja Verde')
    await expect(lerCopia(f, 'outra', base)).rejects.toThrow('palavra-passe')
    f[f.length - 1]! ^= 1
    await expect(lerCopia(f, 'segredo inventado', base)).rejects.toThrow('palavra-passe')
  })
  it('recusa ficheiros errados e não perde nada se a reposição falhar', async () => {
    const texto = (x: unknown) => new TextEncoder().encode(JSON.stringify(x))
    const c = await criarCopia(base)
    await expect(lerCopia(new TextEncoder().encode('olá'), '', base)).rejects.toThrow('não é uma cópia')
    await expect(lerCopia(texto({ a: 1 }), '', base)).rejects.toThrow('não é uma cópia')
    await expect(lerCopia(texto({ ...c, versao: 2 }), '', base)).rejects.toThrow('mais recente')
    await expect(lerCopia(texto({ ...c, tabelas: { ...c.tabelas, categorias: [] } }), '', base)).rejects.toThrow('faltam categorias')
    const antes = await tudo()
    const m = c.tabelas.movimentos!
    await expect(restaurarCopia({ ...c, tabelas: { ...c.tabelas, movimentos: [m[0], m[0]] } }, base)).rejects.toThrow()
    expect(await tudo()).toEqual(antes)
  })
  it('lembra a cópia ao fim de 30 dias e fazê-la não conta como alteração', async () => {
    expect(diasDesdeCopia(null, 0)).toBeNull()
    expect(diasDesdeCopia('2030-01-01T10:00:00Z', Date.parse('2030-02-01T11:00:00Z'))).toBe(31)
    const antes = (await lerTudo(base)).ultimaAlteracao
    await registarCopia('2030-01-01T10:00:00Z', base)
    expect(await lerTudo(base)).toMatchObject({ ultimaAlteracao: antes, ultimaCopia: '2030-01-01T10:00:00Z' })
  })

  // ---------- Excel ----------

  it('exporta para Excel os mesmos movimentos e totais', async () => {
    const d = await lerTudo(base)
    d.movimentos[0]!.descricao = '=1+1 <b> & "x"\u0001'
    const folhas = lerXlsx(criarXlsx(folhasParaExportar(d)))
    const mov = folhas.get('Movimentos')!
    expect(mov.size).toBe(d.movimentos.length + 1)
    expect(mov.get(2)!.get('A')).toBe(47506)
    const valores = [...mov].slice(1).map(([, l]) => Math.round((l.get('D') as number) * 100))
    expect(valores.reduce((s, v) => s + v, 0)).toBe(d.movimentos.reduce((s, m) => s + m.valor, 0))
    expect([...mov.values()].at(-1)!.get('C')).toBe('=1+1 <b> & "x"')
    const resumo = folhas.get('Resumo por ciclo')!
    const { porCiclo } = montarPainel(d, { modo: 'todos' })
    expect([resumo.get(2)!.get('A'), resumo.get(3)!.get('C')]).toEqual(['fev-30', 'em curso'])
    expect(resumo.get(2)!.get('H')).toBe(porCiclo[0]!.resumo.despesasCorrentes / 100)
    expect(resumo.get(2)!.get('J')).toBe(porCiclo[0]!.resumo.taxaPoupanca)
  })
})
