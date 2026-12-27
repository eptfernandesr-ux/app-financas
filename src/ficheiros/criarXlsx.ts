import { strToU8, zipSync } from 'fflate'
import { diasEntre } from '../calculo/datas.ts'

/** `null` deixa a célula vazia. */
export type Celula = string | null | { data: string } | { centimos: number } | { fracao: number }
export interface FolhaNova {
  nome: string
  /** Título e largura de cada coluna. */
  colunas: [string, number][]
  linhas: Celula[][]
}

const escapar = (t: string) =>
  // O XML não aceita caracteres de controlo.
  t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const letra = (i: number) => String.fromCharCode(65 + i)
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

// Estilos: 0 normal, 1 cabeçalho, 2 data, 3 euros, 4 percentagem.
const ESTILOS = `${CAB}<styleSheet ${NS}><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${[164, 165, 10].map((n) => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`).join('')}</cellXfs></styleSheet>`

function celula(c: Celula, ref: string, estilo = 0): string {
  if (c === null || c === '') return ''
  if (typeof c === 'string') return `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${escapar(c)}</t></is></c>`
  if ('data' in c) return `<c r="${ref}" s="2"><v>${diasEntre('1899-12-30', c.data)}</v></c>`
  if ('centimos' in c) return `<c r="${ref}" s="3"><v>${c.centimos / 100}</v></c>`
  return `<c r="${ref}" s="4"><v>${c.fracao}</v></c>`
}

/** Cria um Excel no próprio dispositivo, com cabeçalho fixo, filtros e formatos portugueses. */
export function criarXlsx(folhas: readonly FolhaNova[]): Uint8Array<ArrayBuffer> {
  const f: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`${CAB}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${folhas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${NS_R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${CAB}<workbook ${NS} xmlns:r="${NS_R}"><sheets>${folhas.map((x, i) => `<sheet name="${escapar(x.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${folhas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS_R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdE" Type="${NS_R}/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(ESTILOS),
  }
  folhas.forEach(({ colunas, linhas }, i) => {
    const fila = (celulas: readonly Celula[], n: number, estilo = 0) => `<row r="${n}">${celulas.map((c, j) => celula(c, `${letra(j)}${n}`, estilo)).join('')}</row>`
    f[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `${CAB}<worksheet ${NS}><sheetViews><sheetView workbookViewId="0"${i === 0 ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<cols>${colunas.map(([, l], j) => `<col min="${j + 1}" max="${j + 1}" width="${l}" customWidth="1"/>`).join('')}</cols>` +
      `<sheetData>${fila(colunas.map(([t]) => t), 1, 1)}${linhas.map((l, j) => fila(l, j + 2)).join('')}</sheetData>` +
      `<autoFilter ref="A1:${letra(colunas.length - 1)}${linhas.length + 1}"/></worksheet>`)
  })
  return zipSync(f) as Uint8Array<ArrayBuffer>
}
