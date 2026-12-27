// Todos os nomes e valores deste ficheiro são inventados.
import 'fake-indexeddb/auto'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { METAS_INICIAIS } from '../src/calculo/tipos.ts'
import { BaseDeDados, gravarImportacao, guardarMetas, lerMetas, type Importacao, type Movimento } from '../src/armazenamento/bd.ts'
import { lerXlsx } from '../src/ficheiros/xlsx.ts'

const importacao: Importacao = { id: 'i1', feitaEm: '2030-01-01T10:00:00Z', ficheiro: 'exemplo', origem: 'bpi' }
const movimento = (id: string, extra: Partial<Movimento> = {}): Movimento => ({
  id, data: '2030-01-05', conta: 'A', valor: -25, categoria: null, descricao: 'Portagem', descricaoOriginal: 'PORTAGEM',
  nota: '', classificadoPor: null, pendente: false, importacaoId: 'i1', ...extra,
})

describe('base de dados', () => {
  let base: BaseDeDados
  beforeEach(() => { base = new BaseDeDados('teste') })
  afterEach(() => base.delete())

  it('guarda dois movimentos iguais e legítimos no mesmo dia', async () => {
    await gravarImportacao(importacao, [movimento('1'), movimento('2')], base)
    expect(await base.movimentos.where('[conta+data+valor]').equals(['A', '2030-01-05', -25]).count()).toBe(2)
  })
  it('grava tudo ou nada', async () => {
    await expect(gravarImportacao(importacao, [movimento('1'), movimento('1')], base)).rejects.toThrow()
    expect([await base.movimentos.count(), await base.importacoes.count()]).toEqual([0, 0])
  })
  it('recusa cêntimos partidos e datas impossíveis', async () => {
    await expect(gravarImportacao(importacao, [movimento('1', { valor: 1.5 })], base)).rejects.toThrow('cêntimos')
    await expect(gravarImportacao(importacao, [movimento('1', { data: '2030-02-30' })], base)).rejects.toThrow('Data')
  })
  it('usa as metas iniciais até serem alteradas', async () => {
    expect(await lerMetas(base)).toEqual(METAS_INICIAIS)
    await guardarMetas({ ...METAS_INICIAIS, alertaMinimo: 2000 }, base)
    expect((await lerMetas(base)).alertaMinimo).toBe(2000)
  })
})

describe('leitura de Excel', () => {
  it('lê textos, números e ignora fórmulas sem valor guardado', () => {
    const ficheiro = zipSync({
      'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="A &amp; B" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Olá</t></si><si><r><t>Pão </t></r><r><t xml:space="preserve">&lt;3</t></r></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8(
        '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="2"/><c r="C1" t="s"><v>1</v></c></row>' +
          '<row r="2"><c r="A2"><v>-9.5</v></c><c r="B2"><f>A2*2</f><v></v></c><c r="C2" t="inlineStr"><is><t>Fim</t></is></c></row></sheetData>',
      ),
    })
    const folha = lerXlsx(ficheiro).get('A & B')!
    expect(folha.get(1)!.get('A')).toBe('Olá')
    expect(folha.get(1)!.get('C')).toBe('Pão <3')
    expect(folha.get(2)!.get('A')).toBe(-9.5)
    expect(folha.get(2)!.has('B')).toBe(false)
    expect(folha.get(2)!.get('C')).toBe('Fim')
  })
})
