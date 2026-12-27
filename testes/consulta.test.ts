// Todos os nomes e valores deste ficheiro são inventados.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BaseDeDados, editarMovimento, gravarHistorico, guardarRegras } from '../src/armazenamento/bd.ts'
import { comentar } from '../src/calculo/comentario.ts'
import { filtrar } from '../src/calculo/filtros.ts'
import { contasDaCasa, escolhaInicial, mediaCategoria, montarPainel, type DadosPainel } from '../src/calculo/painel.ts'
import { mapaDeTipos, totaisPorCategoria } from '../src/calculo/totais.ts'
import { METAS_INICIAIS, type MovimentoCalculo } from '../src/calculo/tipos.ts'
import { lerGestor } from '../src/importacao/excel.ts'
import { chaveParaRegra, type Regra } from '../src/importacao/regras.ts'
import { criarXlsx, folhasExemplo } from './excelInventado.ts'

const mov = (data: string, categoria: string | null, valor: number): MovimentoCalculo => ({ data, conta: 'A', categoria, valor })
const dados: DadosPainel = {
  metas: METAS_INICIAIS,
  categorias: [
    { nome: 'Ordenado', tipo: 'Receita' },
    { nome: 'Energia', tipo: 'Fixa' },
    { nome: 'Água da rede', tipo: 'Fixa' },
    { nome: 'Jantares', tipo: 'Discricionária' },
    { nome: 'Obras', tipo: 'Pontual (casa)' },
  ],
  ciclos: [
    { etiqueta: 'fev-30', inicio: '2030-01-24', fim: '2030-02-21' },
    { etiqueta: 'mar-30', inicio: '2030-02-22', fim: '2030-03-24' },
    { etiqueta: 'abr-30', inicio: '2030-03-25', fim: null },
  ],
  movimentos: [
    mov('2030-01-24', 'Ordenado', 100000), mov('2030-02-01', 'Energia', -6000), mov('2030-02-02', 'Jantares', -10000),
    mov('2030-02-22', 'Ordenado', 100000), mov('2030-03-01', 'Energia', -5000), mov('2030-03-02', 'Jantares', -40000), mov('2030-03-03', 'Água da rede', -500),
    mov('2030-03-25', 'Ordenado', 100000), mov('2030-03-26', 'Jantares', -1000), mov('2030-03-27', null, -50),
  ],
}
const um = (c: string) => montarPainel(dados, { modo: 'intervalo', de: c, ate: c })

describe('painel', () => {
  it('abre no último ciclo completo', () => {
    expect(escolhaInicial(dados.ciclos)).toEqual({ modo: 'intervalo', de: 'mar-30', ate: 'mar-30' })
    expect(escolhaInicial([])).toEqual({ modo: 'todos' })
  })
  it('compara com o ciclo anterior e ordena os alertas primeiro', () => {
    const p = um('mar-30')
    expect([p.rotulo, p.rotuloAnterior]).toEqual(['mar-30', 'fev-30'])
    expect(p.subidas.map((s) => [s.categoria, s.estado])).toEqual([['Jantares', 'alerta'], ['Água da rede', 'subiu']])
    expect(p.top[0]).toMatchObject({ categoria: 'Jantares', valor: 40000 })
  })
  it('sem histórico não compara', () => {
    const p = montarPainel(dados, { modo: 'todos' })
    expect([p.rotulo, p.rotuloAnterior, p.subidas.length]).toEqual(['fev-30 a abr-30', null, 0])
  })
  it('deixa o ciclo em curso fora da média', () => {
    expect(mediaCategoria(um('mar-30').porCiclo, 'Jantares')).toBe(25000)
  })
  it('põe as contas da casa lado a lado até ao fim do período', () => {
    const c = contasDaCasa(um('mar-30'), dados.categorias)
    expect(c.ciclos.map((x) => x.etiqueta)).toEqual(['fev-30', 'mar-30'])
    expect(c.contas).toEqual([{ nome: 'Água', valores: [0, 500] }, { nome: 'Luz', valores: [6000, 5000] }])
  })
  it('tira da categoria o que foi marcado à mão como neutro, mas não o que continua a ser despesa', () => {
    const tipos = mapaDeTipos(dados.categorias)
    const lista: MovimentoCalculo[] = [{ ...mov('2030-02-02', 'Jantares', -100), tipoManual: 'Neutro' }, { ...mov('2030-02-02', 'Jantares', -7), tipoManual: 'Fixa' }]
    expect(totaisPorCategoria(lista, tipos).get('Jantares')).toBe(7)
    expect(totaisPorCategoria(lista, tipos, true).get('Jantares')).toBe(107)
  })
})

describe('comentário', () => {
  const texto = (p = um('mar-30')) => comentar(p, METAS_INICIAIS).join(' ')
  it('resume o ciclo com os números certos', () => {
    expect(texto()).toContain('sobraram 545,00\u00a0€, 54,5% das receitas, dentro da meta de 20%')
    expect(texto()).toContain('acima do limite de 30%')
    expect(texto()).toContain('Face a fev-30, gastaste mais 295,00\u00a0€')
    expect(texto()).toContain('O que mais subiu foi Jantares: mais 300,00\u00a0€')
  })
  it('num ciclo em curso não fala de descidas e avisa do que falta classificar', () => {
    const t = texto(um('abr-30'))
    expect(t).toContain('ainda vão mudar')
    expect(t).toContain('Falta classificar 1 movimento')
    expect(t).not.toMatch(/menos|desceu/)
  })
  it('sem receitas ou com sobra negativa não inventa percentagens', () => {
    const p = montarPainel({ ...dados, movimentos: [mov('2030-02-01', 'Jantares', -100)] }, { modo: 'intervalo', de: 'fev-30', ate: 'fev-30' })
    expect(texto(p)).toContain('não há receitas')
    const q = montarPainel({ ...dados, movimentos: [mov('2030-02-01', 'Jantares', -100), mov('2030-02-01', 'Ordenado', 40)] }, { modo: 'intervalo', de: 'fev-30', ate: 'fev-30' })
    expect(texto(q)).toContain('passaram as receitas em 0,60\u00a0€')
  })
})

describe('pesquisa', () => {
  const lista = [
    { ...mov('2030-02-01', 'Jantares', -2340), descricao: 'Café São João', descricaoOriginal: null, nota: 'anos da avó' },
    { ...mov('2030-03-01', null, 500), conta: 'B', descricao: 'Loja', descricaoOriginal: 'COMPRA LOJA', nota: '' },
  ]
  const f = { texto: '', ciclo: null, conta: '', categoria: '' as string | null }
  it('encontra sem acentos, por nota e por valor', () => {
    for (const texto of ['sao joao', 'AVÓ café', '23,40', '-23,40']) expect(filtrar(lista, { ...f, texto })).toEqual([lista[0]])
    expect(filtrar(lista, { ...f, texto: 'xyz' })).toEqual([])
  })
  it('filtra por ciclo, conta e por classificar', () => {
    expect(filtrar(lista, { ...f, ciclo: dados.ciclos[0]! })).toEqual([lista[0]])
    expect(filtrar(lista, { ...f, conta: 'B' })).toEqual([lista[1]])
    expect(filtrar(lista, { ...f, categoria: null })).toEqual([lista[1]])
    expect(filtrar(lista, f)).toHaveLength(2)
  })
})

describe('edição', () => {
  let base: BaseDeDados
  beforeEach(async () => {
    base = new BaseDeDados('teste-edicao')
    await gravarHistorico(lerGestor(criarXlsx(folhasExemplo())), 'x', base)
  })
  afterEach(() => base.delete())
  const primeiro = async (descricao: string) => (await base.movimentos.filter((m) => m.descricao === descricao).first())!
  const regra: Regra = { id: 'loja verde', texto: 'Loja Verde', categoria: 'Cafés', sentido: 'saida', valorMin: null, valorMax: null }

  it('marca a correção como manual e só cria regra quando se pede', async () => {
    const m = await primeiro('Loja Verde')
    await editarMovimento(m.id, { categoria: 'Cafés', tipoManual: null, nota: ' olá ' }, null, base)
    expect(await base.movimentos.get(m.id)).toMatchObject({ categoria: 'Cafés', classificadoPor: 'manual', nota: 'olá', valor: m.valor, data: m.data })
    expect(await base.regras.count()).toBe(0)
    await editarMovimento(m.id, { categoria: 'Cafés', tipoManual: null, nota: '' }, regra, base)
    expect(await base.regras.get('loja verde')).toEqual(regra)
    expect(await base.movimentos.filter((x) => x.categoria === 'Mercearia').count()).toBe(2) // os outros não mudam
  })
  it('mudar só a nota não conta como correção da categoria', async () => {
    const m = await primeiro('Loja Verde')
    await editarMovimento(m.id, { categoria: m.categoria, tipoManual: 'Essencial variável', nota: 'x' }, null, base)
    expect(await base.movimentos.get(m.id)).toMatchObject({ classificadoPor: 'excel', tipoManual: null })
  })
  it('recusa categorias que não existem e não grava nada', async () => {
    const m = await primeiro('Loja Verde')
    await expect(editarMovimento(m.id, { categoria: 'Nada', tipoManual: null, nota: 'x' }, regra, base)).rejects.toThrow('já não existe')
    expect((await base.movimentos.get(m.id))!.nota).toBe('com cupão')
    expect(await base.regras.count()).toBe(0)
  })
  it('aprovar propostas não apaga as regras criadas em correções', async () => {
    await base.regras.add(regra)
    const outra = { ...regra, id: 'portagem', texto: 'Portagem' }
    await guardarRegras([outra], ['portagem', 'bazar'], base)
    await guardarRegras([], ['portagem', 'bazar'], base)
    expect((await base.regras.toArray()).map((r) => r.id)).toEqual(['loja verde'])
  })
  it('não oferece regra para descrições vagas', () => {
    const t = (descricao: string) => chaveParaRegra({ descricao, descricaoOriginal: null, conta: 'Banco Azul' })?.texto ?? null
    expect(t('Loja Verde (compras)')).toBe('Loja Verde')
    expect(t('MB WAY +351000000001')).toBe('+351000000001')
    for (const vago of ['Payment (exemplo)', 'Transferência para alguém', 'Azul – comissão']) expect(t(vago)).toBeNull()
  })
})
