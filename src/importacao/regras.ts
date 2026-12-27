import type { Centimos, Tipo } from '../calculo/tipos.ts'
import type { CategoriaExcel, MovimentoExcel } from './excel.ts'
import { contem, lerTexto, normalizar, TELEFONE, textoParaProcurar } from './textos.ts'

type Classificado = Pick<MovimentoExcel, 'conta' | 'descricao' | 'valor' | 'categoria'> & { descricaoOriginal?: string | null }

export interface Regra {
  /** Palavras a procurar, já normalizadas: não pode haver duas regras para as mesmas. */
  id: string
  /** O texto como se mostra. */
  texto: string
  categoria: string
  sentido: 'entrada' | 'saida' | null
  /** Limites do valor, sem sinal. */
  valorMin: Centimos | null
  valorMax: Centimos | null
  /** Só nesta conta. Sem isto vale para todas. */
  conta?: string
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

/** Palavras do banco, que aparecem em movimentos de todo o género. */
const GENERICO = /^(payment|mb way|transferencia|transf|trf|carregamento|levantamento|para|prestacao|mobilizacao|constituicao|reforco|arredondamentos)\b/

/** Tira ao texto os comentários acrescentados à mão: `Loja (mobília)` e `Loja – prenda`. */
function essencia(descricao: string): string {
  const telefone = descricao.match(TELEFONE)
  if (telefone) return telefone[0]
  return descricao.replace(/\s*\(.*$/, '').replace(/\s+[–-]\s.*$/, '').trim()
}

/** O que um texto do extrato tem de próprio: loja, pessoa ou IBAN. `null` se for vago demais. */
function chaveDoExtrato(original: string): { id: string; texto: string } | null {
  const { chave, titulo } = lerTexto(original)
  const id = normalizar(chave)
  if (id.length < 2 || /^(payment|pagamento|mb way|transferencia|carregamento|para|de)\b/.test(id)) return null
  // Um IBAN não diz nada a ninguém: mostra-se de quem é.
  return { id, texto: /^[a-z]{2}\d{13}/.test(id) ? `${titulo} (…${id.slice(-4)})` : chave }
}

/** Texto para uma regra "este e os futuros iguais", ou `null` se for vago demais para ser seguro. */
export function chaveParaRegra(m: { descricao: string; descricaoOriginal: string | null; conta: string }): { id: string; texto: string } | null {
  if (m.descricaoOriginal !== null) return chaveDoExtrato(m.descricaoOriginal)
  const texto = essencia(m.descricao)
  const id = normalizar(texto)
  return id.length < 2 || GENERICO.test(id) || normalizar(m.conta).split(' ').includes(id) ? null : { id, texto }
}

/** Categoria dada pelas regras aprovadas, ou `null` se nenhuma servir ou se não concordarem. */
export function classificar(
  m: { conta: string; valor: Centimos; descricao: string; descricaoOriginal: string | null },
  regras: readonly Regra[],
): string | null {
  const texto = textoParaProcurar(m)
  const valor = Math.abs(m.valor)
  const servem = regras.filter((r) =>
    (r.sentido === null || (r.sentido === 'entrada') === m.valor > 0) &&
    (r.valorMin === null || valor >= r.valorMin) &&
    (r.valorMax === null || valor <= r.valorMax) &&
    (!r.conta || r.conta === m.conta) &&
    contem(texto, r.id))
  // Ganha o texto mais específico: "Loja Norte" antes de "Loja".
  const maior = Math.max(...servem.map((r) => r.id.length))
  const categorias = new Set(servem.filter((r) => r.id.length === maior).map((r) => r.categoria))
  return categorias.size === 1 ? [...categorias][0]! : null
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
  const grupos = new Map<string, { texto: string; lista: Classificado[]; extrato: boolean }>()
  const juntar = (id: string, texto: string, m: Classificado, extrato: boolean) => {
    if (!grupos.has(id)) grupos.set(id, { texto, lista: [], extrato })
    const g = grupos.get(id)!
    if (!g.lista.includes(m)) g.lista.push(m)
    g.extrato ||= extrato
  }
  for (const m of movimentos) {
    if (m.categoria === null) continue
    const interno = info.get(m.categoria)?.tipo === 'Interno'
    const texto = essencia(m.descricao)
    const id = normalizar(texto)
    const original = m.descricaoOriginal ?? null
    if (!interno && id.length >= 2 && !contas.has(id)) juntar(id, texto, m, false)
    // Os bancos escrevem os nomes de outra forma: aprende-se também com o texto do extrato.
    if (original === null || (!interno && id.length >= 2 && !GENERICO.test(id) && contem(textoParaProcurar({ descricao: m.descricao, descricaoOriginal: original }), id))) continue
    const chave = chaveDoExtrato(original)
    if (chave) juntar(chave.id, chave.texto, m, true)
  }

  const propostas: Proposta[] = []
  const ambiguas: Ambigua[] = []
  for (const [id, { texto, lista, extrato }] of grupos) {
    const contagem = new Map<string, number>()
    for (const m of lista) contagem.set(m.categoria!, (contagem.get(m.categoria!) ?? 0) + 1)
    if (contagem.size > 1) {
      ambiguas.push({
        texto,
        categorias: [...contagem].map(([categoria, vezes]) => ({ categoria, vezes })).sort((a, b) => b.vezes - a.vezes),
      })
      continue
    }
    if (GENERICO.test(id) && !extrato) continue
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
      ...(tipo === 'Interno' ? { conta: lista[0]!.conta } : {}),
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
