// Todos os nomes e valores deste ficheiro são inventados.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apagarTudo, BaseDeDados, gravarHistorico, guardarRegras, lerMetas } from '../src/armazenamento/bd.ts'
import { lerGestor } from '../src/importacao/excel.ts'
import { proporRegras } from '../src/importacao/regras.ts'
import { normalizar } from '../src/importacao/textos.ts'
import { verificar } from '../src/importacao/verificacao.ts'
import { criarXlsx, folhasExemplo } from './excelInventado.ts'

const ler = (mudar: (f: ReturnType<typeof folhasExemplo>) => void = () => {}) => {
  const f = folhasExemplo()
  mudar(f)
  return lerGestor(criarXlsx(f))
}

describe('leitura do Excel do gestor', () => {
  it('lê movimentos em cêntimos, com datas, notas e tipos escritos à mão', () => {
    const e = ler()
    expect(e.avisos).toEqual([])
    expect(e.movimentos).toHaveLength(10)
    expect(e.movimentos[1]).toMatchObject({ linha: 3, data: '2030-01-27', valor: -10010, categoria: 'Mercearia', tipoManual: null })
    expect(e.movimentos[2]!.nota).toBe('com cupão')
    expect(e.movimentos[7]!.tipoManual).toBe('Neutro')
  })
  it('deixa em curso o ciclo que acaba depois do último movimento', () => {
    expect(ler().ciclos).toMatchObject([
      { etiqueta: 'fev-30', inicio: '2030-01-23', fim: '2030-02-21', nota: 'Primeiro' },
      { etiqueta: 'mar-30', inicio: '2030-02-22', fim: null },
    ])
  })
  it('lê metas, saldos, poupanças e planos', () => {
    const e = ler()
    expect(e.metas).toMatchObject({ alertaMinimo: 1500, taxaPoupanca: 0.25, necessidades: 0.5 })
    expect(e.saldos[1]).toEqual({ conta: 'Banco Azul conjunta', ciclo: 'mar-30', inicial: 82720, final: 182220 })
    expect(e.poupancas).toEqual([{ conta: 'Mealheiro', data: '2030-02-26', saldo: 50050 }])
    expect(e.planos).toEqual([{ categoria: 'Mercearia', aporteMensal: 2500, valorMercado: 11000, data: '2030-02-26', rentabilidade: 0.1 }])
  })
  it('avisa em vez de ignorar linhas com problemas', () => {
    const e = ler((f) => {
      f.Movimentos![12] = ['ontem', 'Banco Azul conjunta', 'Sem data', -1, 'Cafés']
      f.Movimentos![13] = [47541, 'Banco Azul conjunta', 'Estranho', -1, 'Não existe']
    })
    expect(e.avisos).toHaveLength(2)
    expect(e.movimentos.at(-1)).toMatchObject({ descricao: 'Estranho', categoria: null })
  })
  it('recusa outro ficheiro com uma mensagem clara', () => {
    expect(() => lerGestor(criarXlsx({ Folha1: { 1: ['x'] } }))).toThrow('Falta a folha')
    expect(() => lerGestor(new Uint8Array([1, 2, 3]))).toThrow()
  })
})

describe('verificação', () => {
  it('confirma os saldos e mostra a diferença quando não batem', () => {
    expect(verificar(ler()).tudoCerto).toBe(true)
    const errado = verificar(ler((f) => { f.Movimentos![3]![3] = -100 }))
    expect(errado.tudoCerto).toBe(false)
    expect(errado.ciclos[0]!.saldos[0]!.diferenca).toBe(10)
  })
  it('compara com os totais guardados pelo Excel', () => {
    const analise = (mercearia: number) => ler((f) => {
      f.Análise = {
        4: ['Indicador / categoria', 'Tipo', 'fev-30', 'mar-30'],
        5: ['Início do ciclo', null, 47506, 47536],
        9: ['Receitas', null, 1000, 1000],
        15: ['Taxa de poupança', null, 0.8, 0.9],
        25: ['Mercearia', 'Essencial variável', mercearia, 0],
      }
    })
    expect(verificar(analise(160.3)).ciclos[0]).toMatchObject({ comparados: 2, diferencas: [] })
    expect(verificar(analise(160)).ciclos[0]!.diferencas).toEqual([{ rotulo: 'Mercearia', app: 16030, excel: 16000 }])
  })
})

describe('regras propostas', () => {
  const { propostas, ambiguas } = proporRegras(ler().movimentos, ler().categorias)
  const regra = (t: string) => propostas.find((p) => p.texto === t)
  it('ignora acentos, maiúsculas e pontuação', () => {
    expect(normalizar('  Pão & Café, S.A. ')).toBe('pao cafe s a')
  })
  it('propõe o que foi sempre igual', () => {
    expect(regra('Loja Verde')).toMatchObject({ categoria: 'Mercearia', vezes: 2, sentido: 'saida', duvida: '' })
    expect(regra('Fábrica')).toMatchObject({ categoria: 'Ordenado', sentido: 'entrada' })
  })
  it('limita o valor das regras por telefone', () => {
    expect(regra('+351000000001')).toMatchObject({ valorMin: 100, valorMax: 900, duvida: '' })
  })
  it('nunca propõe o que é ambíguo nem palavras do banco', () => {
    expect(ambiguas.map((a) => a.texto)).toEqual(['Bazar'])
    expect(propostas.some((p) => /Bazar|Transfer/.test(p.texto))).toBe(false)
  })
  it('pede confirmação quando um texto cabe noutro com outra categoria', () => {
    const e = ler((f) => { f.Movimentos![12] = [47541, 'Banco Azul conjunta', 'Loja Verde Café', -1, 'Cafés'] })
    expect(proporRegras(e.movimentos, e.categorias).propostas.find((p) => p.texto === 'Loja Verde')!.duvida).toContain('outra categoria')
  })
})

describe('gravar o histórico', () => {
  let base: BaseDeDados
  beforeEach(() => { base = new BaseDeDados('teste-historico') })
  afterEach(() => base.delete())

  it('grava tudo e devolve os mesmos totais', async () => {
    const e = ler()
    await gravarHistorico(e, 'exemplo.xlsx', base)
    const lido = {
      movimentos: await base.movimentos.toArray(), categorias: await base.categorias.toArray(),
      ciclos: await base.ciclos.orderBy('inicio').toArray(), saldos: await base.saldos.toArray(), totaisExcel: null,
    }
    expect(verificar(lido).ciclos.map((c) => c.resumo)).toEqual(verificar(e).ciclos.map((c) => c.resumo))
    expect(verificar(lido).tudoCerto).toBe(true)
    expect((await lerMetas(base)).alertaMinimo).toBe(1500)
  })
  it('importar duas vezes não duplica nada', async () => {
    await gravarHistorico(ler(), 'exemplo.xlsx', base)
    await expect(gravarHistorico(ler(), 'exemplo.xlsx', base)).rejects.toThrow('já tem movimentos')
    expect(await base.movimentos.count()).toBe(10)
  })
  it('guarda as regras aprovadas e apaga tudo a pedido', async () => {
    const e = ler()
    await gravarHistorico(e, 'exemplo.xlsx', base)
    await guardarRegras([{ id: 'x', texto: 'X', categoria: 'Cafés', sentido: null, valorMin: null, valorMax: null }], ['x'], base)
    expect(await base.regras.count()).toBe(1)
    await apagarTudo(base)
    expect((await Promise.all(base.tables.map((t) => t.count()))).every((n) => n === 0)).toBe(true)
  })
})
