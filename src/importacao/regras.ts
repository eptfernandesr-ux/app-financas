import type { Centimos, Tipo } from '../calculo/tipos.ts'
import type { CategoriaExcel, MovimentoExcel } from './excel.ts'

type Classificado = Pick<MovimentoExcel, 'conta' | 'descricao' | 'valor' | 'categoria'>

export interface Regra {
  /** O próprio texto normalizado: não pode haver duas regras para o mesmo texto. */
  id: string
  /** Palavras a procurar na descrição, sem diferenciar acentos nem maiúsculas. */
  texto: string
  categoria: string
  sentido: 'entrada' | 'saida' | null
  /** Limites do valor, sem sinal. */
  valorMin: Centimos | null
  valorMax: Centimos | null
}

export interface Proposta extends Regra {
  vezes: number
  /** Vazio = segura. Senão, porque convém confirmar. */
  duvida: string
}
export interface Ambigua {
  texto: string
  categorias: { categoria: string; vezes: number }[]
}

export const normalizar = (t: string) =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}+]+/gu, ' ').trim()

const contem = (frase: string, parte: string) => ` ${frase} `.includes(` ${parte} `)

const TELEFONE = /\+\d{9,15}/
/** Palavras do banco, que aparecem em movimentos de todo o género. */
const GENERICO = /^(payment|mb way|transferencia|transf|trf|carregamento|levantamento|para|prestacao|mobilizacao|constituicao|reforco|arredondamentos)\b/

/** Tira ao texto os comentários acrescentados à mão: `Loja (mobília)` e `Loja – prenda`. */
function essencia(descricao: string): string {
  const telefone = descricao.match(TELEFONE)
  if (telefone) return telefone[0]
  return descricao.replace(/\s*\(.*$/, '').replace(/\s+[–-]\s.*$/, '').trim()
}

/** Texto para uma regra "este e os futuros iguais", ou `null` se for vago demais para ser seguro. */
export function textoParaRegra(m: { descricao: string; descricaoOriginal: string | null; conta: string }): string | null {
  const texto = essencia(m.descricaoOriginal ?? m.descricao)
  const id = normalizar(texto)
  return id.length < 2 || GENERICO.test(id) || normalizar(m.conta).split(' ').includes(id) ? null : texto
}

/** `MB WAY de 15-16 €` na folha Categorias limita o valor das regras por telefone. */
function limitesMbWay(exemplos: string): { min: Centimos; max: Centimos } | null {
  const m = exemplos.match(/MB WAY de (\d+)\s*[-–]\s*(\d+)\s*€/i)
  return m ? { min: Number(m[1]) * 100, max: Number(m[2]) * 100 } : null
}

/**
 * Propõe regras a partir do histórico já classificado. Nada entra em vigor
 * sem aprovação; o que teve mais do que uma categoria é sempre perguntado.
 */
export function proporRegras(
  movimentos: readonly Classificado[],
  categorias: readonly CategoriaExcel[],
): { propostas: Proposta[]; ambiguas: Ambigua[] } {
  const info = new Map(categorias.map((c) => [c.nome, c]))
  const contas = new Set(movimentos.map((m) => normalizar(m.conta)))
  const grupos = new Map<string, { texto: string; lista: Classificado[] }>()
  for (const m of movimentos) {
    if (m.categoria === null || info.get(m.categoria)?.tipo === 'Interno') continue
    const texto = essencia(m.descricao)
    const id = normalizar(texto)
    if (id.length < 2 || contas.has(id)) continue
    if (!grupos.has(id)) grupos.set(id, { texto, lista: [] })
    grupos.get(id)!.lista.push(m)
  }

  const propostas: Proposta[] = []
  const ambiguas: Ambigua[] = []
  for (const [id, { texto, lista }] of grupos) {
    const contagem = new Map<string, number>()
    for (const m of lista) contagem.set(m.categoria!, (contagem.get(m.categoria!) ?? 0) + 1)
    if (contagem.size > 1) {
      ambiguas.push({
        texto,
        categorias: [...contagem].map(([categoria, vezes]) => ({ categoria, vezes })).sort((a, b) => b.vezes - a.vezes),
      })
      continue
    }
    if (GENERICO.test(id)) continue
    const categoria = lista[0]!.categoria!
    const { tipo, exemplos } = info.get(categoria)!
    const limites = TELEFONE.test(id) ? limitesMbWay(exemplos) : null
    const sinais = new Set(lista.map((m) => Math.sign(m.valor)))
    const conflito = [...grupos].find(([outro, g]) => outro !== id && contem(outro, id) && g.lista.some((m) => m.categoria !== categoria))
    propostas.push({
      id,
      texto,
      categoria,
      sentido: sinais.size > 1 ? null : sinais.has(1) ? 'entrada' : 'saida',
      valorMin: limites?.min ?? null,
      valorMax: limites?.max ?? null,
      vezes: lista.length,
      duvida: motivo(tipo, lista.length, conflito?.[1].texto, limites !== null),
    })
  }
  const ordem = (a: { texto: string }, b: { texto: string }) => a.texto.localeCompare(b.texto, 'pt')
  return { propostas: propostas.sort(ordem), ambiguas: ambiguas.sort(ordem) }
}

function motivo(tipo: Tipo, vezes: number, conflito: string | undefined, confirmadaNaFolha: boolean): string {
  if (tipo === 'Pontual (casa)') return 'As despesas da casa são pontuais'
  if (tipo === 'Neutro') return 'Não conta para receitas nem despesas'
  if (conflito) return `"${conflito}" tem outra categoria`
  if (vezes === 1 && !confirmadaNaFolha) return 'Só apareceu uma vez'
  return ''
}
