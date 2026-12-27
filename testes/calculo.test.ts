// Todos os nomes e valores deste ficheiro são inventados.
import { describe, expect, it } from 'vitest'
import * as A from '../src/calculo/analise.ts'
import { abrirCiclo, cicloDaData, validarCiclos } from '../src/calculo/ciclos.ts'
import { dataDeSerieExcel, dataValida, diasEntre, etiquetaDoCiclo, somarDias } from '../src/calculo/datas.ts'
import { eurosParaCentimos, formatarPercentagem, formatarValor, lerValor } from '../src/calculo/dinheiro.ts'
import { agruparPorCiclo, mapaDeTipos, resumir, totaisPorCategoria } from '../src/calculo/totais.ts'
import { METAS_INICIAIS, type Categoria, type Ciclo, type MovimentoCalculo } from '../src/calculo/tipos.ts'

const categorias: Categoria[] = [
  { nome: 'Ordenado', tipo: 'Receita' },
  { nome: 'Reembolso seguro', tipo: 'Receita' },
  { nome: 'Amortização', tipo: 'Fixa' },
  { nome: 'Mercearia', tipo: 'Essencial variável' },
  { nome: 'Jantares', tipo: 'Discricionária' },
  { nome: 'Obras', tipo: 'Pontual (casa)' },
  { nome: 'Corretora', tipo: 'Poupança/Invest.' },
  { nome: 'Entre contas', tipo: 'Interno' },
  { nome: 'Acertos', tipo: 'Neutro' },
]
const tipos = mapaDeTipos(categorias)
const mov = (categoria: string | null, valor: number, data = '2030-03-10', conta = 'A'): MovimentoCalculo => ({ data, conta, valor, categoria })
const ciclos: Ciclo[] = [
  { etiqueta: 'fev-30', inicio: '2030-01-24', fim: '2030-02-21' },
  { etiqueta: 'mar-30', inicio: '2030-02-22', fim: '2030-03-24' },
  { etiqueta: 'abr-30', inicio: '2030-03-25', fim: '2030-04-23' },
  { etiqueta: 'mai-30', inicio: '2030-04-24', fim: null },
]

describe('dinheiro', () => {
  it('converte euros em cêntimos sem erros de vírgula flutuante', () => {
    expect(eurosParaCentimos(-9.699999999999999)).toBe(-970)
    expect(eurosParaCentimos(1.005)).toBe(101)
    expect(eurosParaCentimos(0.1 + 0.2)).toBe(30)
    expect(Object.is(eurosParaCentimos(-0), 0)).toBe(true)
    expect(() => eurosParaCentimos(NaN)).toThrow()
  })
  it('lê valores portugueses e recusa o que não é claro', () => {
    expect(lerValor('1 234,56 €')).toBe(123456)
    expect(lerValor('1.234,5')).toBe(123450)
    expect(lerValor('1.234')).toBe(123400)
    expect(lerValor('−23,40')).toBe(-2340)
    expect(lerValor('12.50')).toBe(1250)
    for (const mau of ['', 'abc', '1,234,56', '12,345', '1.23.4']) expect(lerValor(mau)).toBeNull()
  })
  it('formata em português', () => {
    expect(formatarValor(123456789)).toBe('1\u00a0234\u00a0567,89\u00a0€')
    expect(formatarValor(-5)).toBe('−0,05\u00a0€')
    expect(formatarPercentagem(0.396)).toBe('39,6%')
    expect(formatarPercentagem(-0.0491)).toBe('−4,9%')
    expect(formatarPercentagem(-0.0001)).toBe('0,0%')
    expect(formatarPercentagem(null)).toBe('–')
  })
})

describe('datas', () => {
  it('soma dias sem tropeçar na mudança da hora nem em anos bissextos', () => {
    expect(somarDias('2030-03-30', 2)).toBe('2030-04-01')
    expect(somarDias('2028-02-28', 1)).toBe('2028-02-29')
    expect(diasEntre('2030-10-26', '2030-10-28')).toBe(2)
  })
  it('converte datas do Excel e valida', () => {
    expect(dataDeSerieExcel(1)).toBe('1899-12-31')
    expect(dataDeSerieExcel(45292)).toBe('2024-01-01')
    expect(dataValida('2030-02-30')).toBe(false)
    expect(dataValida('30-02-2030')).toBe(false)
  })
  it('dá ao ciclo a etiqueta do mês seguinte', () => {
    expect(etiquetaDoCiclo('2030-07-24')).toBe('ago-30')
    expect(etiquetaDoCiclo('2030-12-22')).toBe('jan-31')
  })
})

describe('ciclos', () => {
  it('inclui o primeiro e o último dia', () => {
    expect(cicloDaData(ciclos, '2030-02-21')?.etiqueta).toBe('fev-30')
    expect(cicloDaData(ciclos, '2030-02-22')?.etiqueta).toBe('mar-30')
    expect(cicloDaData(ciclos, '2035-01-01')?.etiqueta).toBe('mai-30')
    expect(cicloDaData(ciclos, '2030-01-23')).toBeNull()
  })
  it('fecha o ciclo na véspera do novo ordenado', () => {
    const novos = abrirCiclo(ciclos, '2030-05-23')
    expect(novos.slice(-2)).toEqual([
      { etiqueta: 'mai-30', inicio: '2030-04-24', fim: '2030-05-22' },
      { etiqueta: 'jun-30', inicio: '2030-05-23', fim: null },
    ])
    expect(ciclos.at(-1)!.fim).toBeNull()
    expect(() => abrirCiclo(ciclos, '2030-04-24')).toThrow()
    expect(() => abrirCiclo(ciclos, '2030-04-30')).toThrow('já existe')
  })
  it('encontra intervalos e sobreposições', () => {
    expect(validarCiclos(ciclos)).toEqual([])
    expect(validarCiclos([{ ...ciclos[0]!, fim: '2030-02-19' }, ciclos[1]!])[0]).toContain('dias sem ciclo')
    expect(validarCiclos([{ ...ciclos[0]!, fim: '2030-02-22' }, ciclos[1]!])[0]).toContain('sobrepõem-se')
    expect(validarCiclos([{ ...ciclos[0]!, fim: null }, ciclos[1]!])[0]).toContain('não é o último')
  })
})

describe('resumo', () => {
  const lista = [
    mov('Ordenado', 200000), mov('Reembolso seguro', 3000), mov('Amortização', -40000), mov('Mercearia', -30000),
    mov('Jantares', -5000), mov('Jantares', 2000), mov('Obras', -70000), mov('Corretora', -10000),
    mov('Entre contas', -5000), mov('Entre contas', 5000), mov('Entre contas', 25000), mov('Acertos', -1000), mov(null, -777),
  ]
  const r = resumir(lista, tipos)
  it('aplica as regras de cada tipo', () => {
    expect(r).toMatchObject({
      receitas: 203000, fixas: 40000, necessidades: 70000, discricionarias: 3000, despesasCorrentes: 73000, sobra: 130000,
      projetoCasa: 70000, investimento: 10000, resultadoCaixa: 50000, internos: 25000, neutros: -1000,
      porClassificar: -777, numeroPorClassificar: 1,
    })
    expect(r.taxaPoupanca).toBeCloseTo(130000 / 203000)
  })
  it('explica a variação do saldo', () => {
    expect(r.resultadoCaixa + r.internos + r.neutros + r.porClassificar).toBe(r.variacaoSaldo)
  })
  it('não altera receitas nem despesas com transferências internas', () => {
    const antes = resumir([mov('Ordenado', 100)], tipos)
    const depois = resumir([mov('Ordenado', 100), mov('Entre contas', -90000)], tipos)
    expect([depois.receitas, depois.despesasCorrentes]).toEqual([antes.receitas, antes.despesasCorrentes])
  })
  it('sem receitas não calcula a taxa', () => {
    expect(resumir([mov('Mercearia', -100)], tipos).taxaPoupanca).toBeNull()
  })
  it('respeita o tipo escolhido só para um movimento', () => {
    expect(resumir([{ ...mov('Jantares', -100), tipoManual: 'Neutro' }], tipos)).toMatchObject({ despesasCorrentes: 0, neutros: -100 })
  })
  it('abate reembolsos na categoria', () => {
    expect(totaisPorCategoria(lista, tipos).get('Jantares')).toBe(3000)
    expect(totaisPorCategoria(lista, tipos).get('Ordenado')).toBe(200000)
  })
  it('separa por ciclo e não esconde os que ficam de fora', () => {
    const g = agruparPorCiclo([mov('Mercearia', -1, '2030-03-24'), mov('Mercearia', -2, '2030-03-25'), mov('Mercearia', -3, '2029-01-01')], ciclos)
    expect(g.porCiclo.get('mar-30')).toHaveLength(1)
    expect(g.porCiclo.get('abr-30')).toHaveLength(1)
    expect(g.foraDeCiclo).toHaveLength(1)
  })
})

describe('período', () => {
  const nomes = (c: Ciclo[] | null) => c?.map((x) => x.etiqueta) ?? null
  it('compara com o anterior do mesmo tamanho', () => {
    const p = A.escolherPeriodo(ciclos, { modo: 'intervalo', de: 'mai-30', ate: 'abr-30' })
    expect([nomes(p.ciclos), nomes(p.anterior), p.temCicloEmCurso]).toEqual([['abr-30', 'mai-30'], ['fev-30', 'mar-30'], true])
  })
  it('diz quando não há histórico suficiente', () => {
    expect(A.escolherPeriodo(ciclos, { modo: 'ultimos', quantos: 3 }).anterior).toBeNull()
    expect(nomes(A.escolherPeriodo(ciclos, { modo: 'completos' }).ciclos)).toEqual(['fev-30', 'mar-30', 'abr-30'])
    expect(A.escolherPeriodo([], { modo: 'todos' })).toEqual({ ciclos: [], anterior: null, temCicloEmCurso: false })
  })
})

describe('alertas', () => {
  const comparar = (atual: number, anterior: number) =>
    A.compararCategorias(categorias, new Map([['Jantares', atual]]), new Map([['Jantares', anterior]]), METAS_INICIAIS)[0]
  it('exige 10 € e 10%', () => {
    expect(comparar(11000, 10000)?.estado).toBe('alerta')
    expect(comparar(10999, 10000)?.estado).toBe('subiu') // menos de 10 €
    expect(comparar(21000, 20000)?.estado).toBe('subiu') // menos de 10%
    expect(comparar(9000, 10000)?.estado).toBe('desceu')
    expect(comparar(10000, 10000)?.estado).toBe('igual')
  })
  it('marca como novo quando não havia gasto', () => {
    expect(comparar(1000, 0)).toMatchObject({ novo: true, percentagem: null, estado: 'alerta' })
    expect(comparar(999, 0)).toMatchObject({ novo: true, estado: 'subiu' })
  })
  it('só olha para despesas correntes', () => {
    expect(A.compararCategorias(categorias, new Map([['Obras', 99999], ['Ordenado', 5]]), new Map(), METAS_INICIAIS)).toEqual([])
    expect(A.topCategorias(categorias, new Map([['Obras', 99999], ['Jantares', 5], ['Mercearia', 7]])).map((t) => t.categoria)).toEqual(['Mercearia', 'Jantares'])
  })
})

describe('metas, fundo de emergência e investimento', () => {
  it('calcula 50/30/20', () => {
    const b = A.blocos503020(resumir([mov('Ordenado', 1000), mov('Mercearia', -500), mov('Jantares', -310)], tipos), METAS_INICIAIS)
    expect([b.necessidades.cumpre, b.despesas.cumpre, b.sobra.cumpre]).toEqual([true, false, false])
    expect(A.blocos503020(resumir([], tipos), METAS_INICIAIS).sobra.cumpre).toBeNull()
  })
  it('deixa o ciclo em curso fora das médias', () => {
    const resumos = new Map(
      ([['fev-30', 100], ['mar-30', 200], ['abr-30', 600], ['mai-30', 90000]] as const).map(([e, v]) => [e, resumir([mov('Mercearia', -v)], tipos)]),
    )
    expect(A.mediaCiclosCompletos(ciclos, resumos, (r) => r.necessidades)).toBe(300)
    expect(A.mediaCiclosCompletos(ciclos, resumos, (r) => r.necessidades, 2)).toBe(400)
  })
  it('mede o fundo de emergência', () => {
    expect(A.fundoEmergencia(100000, 250000, 6)).toEqual({ alvo: 600000, atual: 250000, mesesCobertos: 2.5, falta: 350000 })
    expect(A.fundoEmergencia(100, 9999, 6).falta).toBe(0)
    expect(A.fundoEmergencia(A.media([100, 100, 101])!, 0, 6).alvo).toBe(602) // 6 x 100,33...
  })
  it('calcula o total investido', () => {
    expect(A.totalInvestido(110000, 0.1)).toBe(100000)
    expect(A.totalInvestido(1000, -1)).toBeNull()
  })
  it('mostra a diferença da reconciliação', () => {
    expect(A.diferencaReconciliacao(1000, [{ valor: -300 }, { valor: 50 }], 750)).toBe(0)
    expect(A.diferencaReconciliacao(1000, [{ valor: -300 }], 750)).toBe(-50)
  })
})
