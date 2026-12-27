/** Transforma as descrições dos bancos em nomes legíveis e em textos estáveis para as regras. */

export const normalizar = (t: string) =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, ' ').trim()

export const contem = (frase: string, parte: string) => ` ${frase} `.includes(` ${parte} `)

export const TELEFONE = /\+\d{9,15}/
const IBAN = /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/
/** Separa as linhas de uma descrição do Revolut. */
export const SEPARADOR = ' · '

export interface TextoExtrato {
  /** Nome para mostrar. */
  titulo: string
  /** O que identifica este tipo de movimento. Vazio se for vago demais. */
  chave: string
}

function legivel(t: string): string {
  const limpo = t.replace(/\s+/g, ' ').trim()
  if (limpo !== limpo.toUpperCase()) return limpo
  return limpo.toLowerCase().replace(/(^|[\s./-])(\p{L})(?=\p{L}{2}|\p{L}?$)/gu, (_, a: string, b: string) => a + b.toUpperCase())
}

function transferencia(direcao: 'de' | 'para', resto: string): TextoExtrato {
  const iban = resto.match(IBAN)?.[0]
  const nome = resto.replace(IBAN, '').replace(/[\s,]+$/, '').trim()
  return { titulo: `Transferência ${direcao} ${legivel(nome) || iban}`, chave: iban ?? nome }
}

export function lerTexto(original: string): TextoExtrato {
  const partes = `${original} `.split(SEPARADOR).map((p) => p.trim()).filter(Boolean)
  if (original.includes(SEPARADOR.trimEnd())) return lerTextoRevolut(partes)

  const t = original.trim()
  const semData = t.replace(/^\d\d\/\d\d /, '')
  let m: RegExpMatchArray | null
  // O nome da loja ocupa 20 letras; a seguir vem a localidade, às vezes colada.
  if ((m = semData.match(/^COMPRA ELEC \S+ (.{1,20})/))) return { titulo: legivel(m[1]!), chave: m[1]!.trim() }
  if (/^LEV\. ATM/.test(semData)) return { titulo: 'Levantamento ATM', chave: 'LEV. ATM' }
  if ((m = semData.match(/^TRANSF\. MB WAY .*?P\/TLM \**(\d+)/))) return { titulo: `MB WAY para …${m[1]}`, chave: `TLM ${m[1]}` }
  if ((m = semData.match(/^TRF .*? (DE|P\/) (.+)$/))) return transferencia(m[1] === 'DE' ? 'de' : 'para', m[2]!)
  const telefone = t.match(TELEFONE)
  if (telefone) return { titulo: legivel(t), chave: telefone[0] }
  // Tira números de contrato, datas e referências, que mudam ou não dizem nada.
  const fixo = t
    .replace(/[\s:.-]+(?:N: *)?[\d-]{6,}.*$/, '')
    .replace(/\s+(?:JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ) 20\d\d$/, '')
    .replace(/\s+\d+\/\d+$/, '')
    .trim()
  return { titulo: legivel(fixo), chave: fixo }
}

function lerTextoRevolut(partes: string[]): TextoExtrato {
  const nome = partes[0]!
  const campo = (c: string) => partes.find((p) => p.startsWith(`${c}: `))?.slice(c.length + 2)
  const de = campo('De')
  const para = campo('Para')
  const telefone = (para ?? de)?.match(TELEFONE)?.[0]
  if (telefone) return { titulo: `MB WAY ${telefone}`, chave: telefone }
  if (/^(Carregamento|Transferência|Payment|Pagamento)/i.test(nome)) {
    const iban = (de ?? para)?.match(IBAN)?.[0]
    const referencia = campo('Referência')
    const outro = (de ?? para ?? referencia ?? '').replace(IBAN, '').replace(/[\s,]+$/, '')
    return { titulo: outro && !contem(normalizar(nome), normalizar(outro)) ? `${nome} (${legivel(outro)})` : nome, chave: iban ?? outro }
  }
  if (/^Levantamento de numerário/i.test(nome)) return { titulo: nome, chave: 'Levantamento de numerário' }
  return { titulo: nome, chave: nome }
}

/** Tudo o que uma regra pode encontrar num movimento. */
export function textoParaProcurar(m: { descricao: string; descricaoOriginal: string | null }): string {
  if (m.descricaoOriginal === null) return normalizar(m.descricao)
  return `${normalizar(m.descricaoOriginal)} | ${normalizar(lerTexto(m.descricaoOriginal).chave)}`
}
