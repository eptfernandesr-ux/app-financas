import { strFromU8, unzipSync } from 'fflate'

/** Células por linha e coluna: `folha.get(2)?.get('A')`. */
export type Folha = Map<number, Map<string, string | number>>

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function texto(xml: string): string {
  return xml.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (tudo, e: string) => {
    if (e[0] !== '#') return ENTIDADES[e] ?? tudo
    return String.fromCodePoint(e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
  })
}

const juntarTextos = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => texto(m[1]!)).join('')

const atributo = (xml: string, nome: string) => {
  const m = xml.match(new RegExp(`(?:^|\\s)${nome}="([^"]*)"`))
  return m ? texto(m[1]!) : undefined
}

/**
 * Lê os valores de um .xlsx no próprio dispositivo. As fórmulas são ignoradas,
 * exceto pelo valor guardado, quando existe.
 */
export function lerXlsx(ficheiro: Uint8Array): Map<string, Folha> {
  const zip = unzipSync(ficheiro, { filter: (f) => /\.(xml|rels)$/.test(f.name) })
  const abrir = (nome: string) => (zip[nome] ? strFromU8(zip[nome]) : '')

  const livro = abrir('xl/workbook.xml')
  if (!livro) throw new Error('Este ficheiro não é um Excel (.xlsx) válido.')

  const partilhados = [...abrir('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => juntarTextos(m[1]!))
  const destinos = new Map<string, string>()
  for (const [r] of abrir('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)) {
    const alvo = atributo(r, 'Target') ?? ''
    destinos.set(atributo(r, 'Id') ?? '', alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo}`)
  }

  const folhas = new Map<string, Folha>()
  for (const [s] of livro.matchAll(/<sheet\b[^>]*>/g)) {
    const xml = abrir(destinos.get(atributo(s, 'r:id') ?? '') ?? '')
    const folha: Folha = new Map()
    for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = atributo(m[1]!, 'r')?.match(/^([A-Z]+)(\d+)$/)
      const dentro = m[2]
      if (!ref || !dentro) continue
      const tipo = atributo(m[1]!, 't')
      const bruto = dentro.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1]
      let valor: string | number | undefined
      if (tipo === 'inlineStr') valor = juntarTextos(dentro)
      else if (!bruto?.trim()) continue // fórmula sem valor guardado
      else if (tipo === 's') valor = partilhados[Number(bruto)]
      else if (tipo === 'str' || tipo === 'e' || tipo === 'd') valor = texto(bruto)
      else valor = Number(bruto)
      if (valor === undefined || valor === '') continue
      const linha = Number(ref[2])
      if (!folha.has(linha)) folha.set(linha, new Map())
      folha.get(linha)!.set(ref[1]!, valor)
    }
    folhas.set(atributo(s, 'name') ?? '', folha)
  }
  return folhas
}
