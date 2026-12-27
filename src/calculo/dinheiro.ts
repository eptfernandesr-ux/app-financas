import type { Centimos } from './tipos.ts'

const MENOS = '\u2212'
const ESPACO = '\u00a0'

/** Converte um número em euros (ex.: vindo do Excel, com erro de vírgula flutuante). */
export function eurosParaCentimos(euros: number): Centimos {
  if (!Number.isFinite(euros)) throw new Error('Valor inválido')
  // `toFixed` limpa o erro de vírgula flutuante: 1.005 * 100 = 100.49999999999999.
  const c = Math.round(Number((Math.abs(euros) * 100).toFixed(6)))
  return c === 0 ? 0 : euros < 0 ? -c : c
}

/**
 * Lê texto em formato português: `1 234,56 €`, `1.234,56`, `−23,4`.
 * Devolve `null` se não for um valor claro; nunca adivinha.
 */
export function lerValor(texto: string): Centimos | null {
  let t = texto.replace(/[\s\u00a0\u202f€]/g, '').replace(/[\u2212\u2013]/g, '-')
  let sinal = 1
  if (/^[+-]/.test(t)) {
    if (t[0] === '-') sinal = -1
    t = t.slice(1)
  }
  let inteiro: string
  let decimal: string
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/))) {
    inteiro = m[1]!.replace(/\./g, '')
    decimal = m[2] ?? ''
  } else if ((m = t.match(/^(\d+)\.(\d{1,2})$/))) {
    inteiro = m[1]!
    decimal = m[2]!
  } else {
    return null
  }
  const c = Number(inteiro) * 100 + Number(decimal.padEnd(2, '0'))
  return c === 0 ? 0 : sinal * c
}

/** `123456` → `1 234,56 €` (espaços que não quebram a linha). */
export function formatarValor(c: Centimos): string {
  const abs = Math.round(Math.abs(c))
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, ESPACO)
  const decimal = String(abs % 100).padStart(2, '0')
  return `${c < 0 && abs > 0 ? MENOS : ''}${inteiro},${decimal}${ESPACO}€`
}

/** `0.396` → `39,6%`; `null` (sem base para calcular) → `–`. */
export function formatarPercentagem(fracao: number | null): string {
  if (fracao === null) return '–'
  const decimas = Math.round(Math.abs(fracao) * 1000)
  const sinal = fracao < 0 && decimas > 0 ? MENOS : ''
  return `${sinal}${Math.floor(decimas / 10)},${decimas % 10}%`
}

/** `20`, `20,5` ou `−7,13%` → fração. `null` se não for claro. */
export function lerPercentagem(texto: string): number | null {
  const centesimas = lerValor(texto.replace('%', ''))
  return centesimas === null ? null : centesimas / 10000
}

/** Valores para um campo editável: `23,4` sem símbolo e sem espaços. */
export const textoValor = (c: Centimos | null) => (c === null ? '' : `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)},${String(Math.abs(c) % 100).padStart(2, '0')}`)
export const textoPercentagem = (f: number | null) => (f === null ? '' : textoValor(Math.round(f * 10000)).replace(/,?0+$/, ''))
