import { etiquetaDoCiclo, somarDias } from './datas.ts'
import type { Ciclo, DataISO } from './tipos.ts'

export const emCurso = (c: Ciclo) => c.fim === null

export function ordenarCiclos<C extends Ciclo>(ciclos: readonly C[]): C[] {
  return [...ciclos].sort((a, b) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0))
}

export function cicloDaData(ciclos: readonly Ciclo[], data: DataISO): Ciclo | null {
  return ciclos.find((c) => data >= c.inicio && (c.fim === null || data <= c.fim)) ?? null
}

/** Fecha o ciclo em curso na véspera do novo ordenado e abre o seguinte. Não altera a lista recebida. */
export function abrirCiclo(ciclos: readonly Ciclo[], dataOrdenado: DataISO): Ciclo[] {
  const lista: Ciclo[] = ordenarCiclos(ciclos)
  const etiqueta = etiquetaDoCiclo(dataOrdenado)
  const ultimo = lista.at(-1)
  if (ultimo && dataOrdenado <= ultimo.inicio) {
    throw new Error('O ordenado tem de ser posterior ao início do último ciclo.')
  }
  if (lista.some((c) => c.etiqueta === etiqueta)) throw new Error(`O ciclo ${etiqueta} já existe.`)
  if (ultimo) lista[lista.length - 1] = { ...ultimo, fim: somarDias(dataOrdenado, -1) }
  return [...lista, { etiqueta, inicio: dataOrdenado, fim: null }]
}

/** Problemas na lista de ciclos, em texto simples. Lista vazia = está tudo bem. */
export function validarCiclos(ciclos: readonly Ciclo[]): string[] {
  const erros: string[] = []
  const lista = ordenarCiclos(ciclos)
  const vistas = new Set<string>()
  lista.forEach((c, i) => {
    if (vistas.has(c.etiqueta)) erros.push(`A etiqueta ${c.etiqueta} está repetida.`)
    vistas.add(c.etiqueta)
    if (c.fim !== null && c.fim < c.inicio) erros.push(`${c.etiqueta} acaba antes de começar.`)
    const seguinte = lista[i + 1]
    if (!seguinte) return
    if (c.fim === null) erros.push(`${c.etiqueta} está em curso, mas não é o último ciclo.`)
    else if (somarDias(c.fim, 1) < seguinte.inicio) erros.push(`Há dias sem ciclo entre ${c.etiqueta} e ${seguinte.etiqueta}.`)
    else if (c.fim >= seguinte.inicio) erros.push(`${c.etiqueta} e ${seguinte.etiqueta} sobrepõem-se.`)
  })
  return erros
}
