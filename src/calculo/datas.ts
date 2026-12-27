import type { DataISO } from './tipos.ts'

const DIA_MS = 86_400_000
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

// UTC em todo o lado: a hora de verão nunca pode mudar o dia.
const paraMs = (d: DataISO) => Date.parse(`${d}T00:00:00Z`)
const deMs = (ms: number): DataISO => new Date(ms).toISOString().slice(0, 10)

export function dataValida(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false
  const ms = paraMs(texto)
  return !Number.isNaN(ms) && deMs(ms) === texto
}

export function somarDias(data: DataISO, dias: number): DataISO {
  return deMs(paraMs(data) + dias * DIA_MS)
}

export function diasEntre(de: DataISO, ate: DataISO): number {
  return Math.round((paraMs(ate) - paraMs(de)) / DIA_MS)
}

/** Número de série do Excel (sistema de 1900) para data. */
export function dataDeSerieExcel(serie: number): DataISO {
  return somarDias('1899-12-30', Math.floor(serie))
}

/** Etiqueta do ciclo que abre nesta data: o mês seguinte. `2030-12-22` → `jan-31`. */
export function etiquetaDoCiclo(inicio: DataISO): string {
  const ano = Number(inicio.slice(0, 4))
  const mes = Number(inicio.slice(5, 7)) // 1–12, que é também o índice do mês seguinte
  const anoFinal = mes === 12 ? ano + 1 : ano
  return `${MESES[mes % 12]}-${String(anoFinal % 100).padStart(2, '0')}`
}
