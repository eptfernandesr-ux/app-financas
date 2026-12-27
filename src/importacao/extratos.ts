import { dataValida, somarDias } from '../calculo/datas.ts'
import { eurosParaCentimos, formatarValor, lerValor } from '../calculo/dinheiro.ts'
import type { Centimos, DataISO } from '../calculo/tipos.ts'
import { lerPdf, type Pedaco } from '../ficheiros/pdf.ts'
import { lerXlsx } from '../ficheiros/xlsx.ts'
import { normalizar, SEPARADOR } from './textos.ts'

export interface LinhaExtrato {
  /** A data usada no histórico: Data Mov. no BPI, lançamento no Revolut. */
  data: DataISO
  /** Data-valor e data da compra: parte do histórico de outubro usou-as. */
  outrasDatas: DataISO[]
  original: string
  valor: Centimos
  pendente: boolean
  /** Passagem para a poupança Revolut, quase sempre um arredondamento. */
  arredondamento: boolean
}

export interface Extrato {
  origem: 'bpi' | 'revolut'
  ficheiro: string
  inicio: DataISO
  fim: DataISO
  saldoInicial: Centimos
  saldoFinal: Centimos
  /** Do mais antigo para o mais recente. */
  linhas: LinhaExtrato[]
  /** Saldo final da poupança, quando o extrato o traz. */
  poupanca: { data: DataISO; saldo: Centimos } | null
}

/** Saldo do extrato no fim de um dia. */
export const saldoNoDia = (e: Extrato, dia: DataISO) =>
  e.linhas.reduce((s, l) => (l.data <= dia ? s + l.valor : s), e.saldoInicial)

export async function lerExtrato(ficheiro: string, bytes: Uint8Array): Promise<Extrato> {
  const inicio = String.fromCharCode(...bytes.slice(0, 4))
  if (inicio.startsWith('PK')) return lerBpi(ficheiro, bytes)
  if (inicio === '%PDF') return lerRevolutPdf(ficheiro, await lerPdf(bytes))
  if (/\.csv$/i.test(ficheiro)) return lerRevolutCsv(ficheiro, new TextDecoder().decode(bytes))
  throw new Error('Não reconheço este ficheiro. Usa o Excel do BPI Net ou o extrato do Revolut em PDF ou CSV.')
}

/** Um extrato que não bate certo consigo próprio foi mal lido: não se usa. */
function conferir(inicial: Centimos, valores: readonly Centimos[], final: Centimos, oque: string): void {
  const diferenca = inicial + valores.reduce((s, v) => s + v, 0) - final
  if (diferenca !== 0) throw new Error(`Não consegui ler ${oque} sem falhas: faltam ou sobram ${formatarValor(Math.abs(diferenca))}. Nada foi importado.`)
}

const dataPt = (t: string): DataISO | null => {
  const m = t.trim().match(/^(\d\d)[/-](\d\d)[/-](\d{4})$/)
  const d = m && `${m[3]}-${m[2]}-${m[1]}`
  return d && dataValida(d) ? d : null
}

// ---------- BPI ----------

export function lerBpi(ficheiro: string, bytes: Uint8Array): Extrato {
  const folha = [...lerXlsx(bytes).values()].find((f) => [...f.values()].some((l) => l.get('A') === 'Data Mov.'))
  if (!folha) throw new Error('Este Excel não é um extrato do BPI Net.')
  const numeros = [...folha.keys()].sort((a, b) => a - b)
  const texto = (l: number, c: string) => String(folha.get(l)?.get(c) ?? '')
  const cabecalho = numeros.find((l) => texto(l, 'A') === 'Data Mov.')!
  const esperado: [string, string][] = [['B', 'Data Valor'], ['C', 'Descrição'], ['D', 'Valor'], ['E', 'Saldo']]
  for (const [c, nome] of esperado) {
    if (!texto(cabecalho, c).startsWith(nome)) throw new Error(`O extrato do BPI não tem a coluna "${nome}" no sítio esperado.`)
  }

  const linhas: (LinhaExtrato & { saldo: Centimos })[] = []
  for (const l of numeros) {
    if (l <= cabecalho) continue
    const data = dataPt(texto(l, 'A'))
    const valor = folha.get(l)?.get('D')
    const saldo = folha.get(l)?.get('E')
    if (data === null && valor === undefined) continue // notas no fim
    if (data === null || typeof valor !== 'number' || typeof saldo !== 'number') throw new Error(`Não percebi a linha ${l} do extrato do BPI.`)
    const original = texto(l, 'C').trim()
    const compra = original.match(/^(\d\d)\/(\d\d) /)
    // A compra não traz o ano; em janeiro pode ser de dezembro.
    let diaCompra = compra && `${data.slice(0, 4)}-${compra[2]}-${compra[1]}`
    if (diaCompra && diaCompra > data) diaCompra = `${Number(data.slice(0, 4)) - 1}${diaCompra.slice(4)}`
    const outras = [dataPt(texto(l, 'B')), diaCompra].filter((d): d is string => !!d && dataValida(d) && d !== data)
    linhas.push({
      data,
      outrasDatas: [...new Set(outras)],
      original,
      valor: eurosParaCentimos(valor),
      saldo: eurosParaCentimos(saldo),
      pendente: false,
      arredondamento: false,
    })
  }
  if (linhas.length === 0) throw new Error('Este extrato do BPI não tem movimentos.')
  linhas.reverse() // vem do mais recente para o mais antigo
  const saldoInicial = linhas[0]!.saldo - linhas[0]!.valor
  linhas.reduce((anterior, l) => {
    conferir(anterior, [l.valor], l.saldo, `o movimento de ${l.data.split('-').reverse().join('/')} do BPI`)
    return l.saldo
  }, saldoInicial)

  const feito = numeros.filter((l) => l < cabecalho && texto(l, 'A').startsWith('Data/Hora')).map((l) => dataPt(texto(l, 'C').slice(0, 10)))[0]
  const ultima = linhas.at(-1)!
  return {
    origem: 'bpi',
    ficheiro,
    inicio: linhas[0]!.data,
    fim: feito && feito > ultima.data ? feito : ultima.data,
    saldoInicial,
    saldoFinal: ultima.saldo,
    linhas: linhas.map(({ saldo: _, ...l }) => l),
    poupanca: null,
  }
}

// ---------- Revolut ----------

const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const ARREDONDAMENTO = /^Para EUR Poupança/i

export function lerRevolutPdf(ficheiro: string, linhas: readonly Pedaco[][]): Extrato {
  const inteira = (l: readonly Pedaco[]) => l.map((p) => p.texto).join(' ')
  const gerado = linhas.map((l) => inteira(l).match(/Gerado a (\d\d\/\d\d\/\d{4})/)?.[1]).find(Boolean)
  if (!gerado || !linhas.some((l) => /Revolut/.test(inteira(l)))) throw new Error('Este PDF não é um extrato do Revolut em português.')
  const fim = dataPt(gerado)!

  const seccoes = { conta: [] as (LinhaExtrato & { saldo: Centimos })[], poupanca: [] as (LinhaExtrato & { saldo: Centimos })[] }
  let seccao: keyof typeof seccoes | null = null
  let inicio: DataISO | null = null
  let colunas: { valor: number; descricao: number; saida: number; entrada: number } | null = null
  let atual: (LinhaExtrato & { saldo: Centimos }) | null = null

  linhas.forEach((l, i) => {
    const t = inteira(l)
    if (/^Operações d/.test(t)) {
      seccao = /^Operações da conta/.test(t) ? 'conta' : 'poupanca'
      atual = null
      // O título pode continuar na linha seguinte.
      const m = normalizar(`${t} ${inteira(linhas[i + 1] ?? [])}`).match(/ de (\d+) de (\w+) de (\d{4}) a /)
      const mes = m ? MESES.indexOf(m[2]!) + 1 : 0
      if (seccao === 'conta' && m && mes) inicio = `${m[3]}-${String(mes).padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
      return
    }
    const x = (nome: string) => l.find((p) => p.texto === nome)?.x
    if (x('Descrição') !== undefined && x('Dinheiro retirado') !== undefined) {
      colunas = { valor: x('Data-Valor') ?? 104, descricao: x('Descrição')!, saida: x('Dinheiro retirado')!, entrada: x('Dinheiro recebido')! }
      return
    }
    if (!seccao || !colunas) return
    const perto = (p: Pedaco, alvo: number) => Math.abs(p.x - alvo) < 6
    const c = colunas
    const data = l[0]!.x < c.valor - 20 ? dataPt(l[0]!.texto) : null
    if (data) {
      const dataValor = l.find((p) => perto(p, c.valor))
      const valores = l.filter((p) => p.x > c.saida - 6 && /€$/.test(p.texto))
      const quantia = valores[0] && lerValor(valores[0].texto)
      const saldo = valores[1] && lerValor(valores[1].texto)
      if (valores.length !== 2 || quantia == null || saldo == null) throw new Error(`Não percebi um movimento de ${l[0]!.texto} do extrato do Revolut. Nada foi importado.`)
      const outra = dataValor && dataPt(dataValor.texto)
      const nome = l.filter((p) => p.x > c.descricao - 6 && p.x < valores[0]!.x && p.x < c.saida - 6).map((p) => p.texto).join(' ')
      atual = {
        data,
        outrasDatas: outra && outra !== data ? [outra] : [],
        original: nome,
        // Entre as duas colunas: uma quantia larga nunca chega à da direita.
        valor: valores[0]!.x < (c.saida + c.entrada) / 2 ? -quantia : quantia,
        saldo,
        pendente: !outra,
        arredondamento: ARREDONDAMENTO.test(nome),
      }
      seccoes[seccao].push(atual)
    } else if (atual && l.length > 0 && perto(l[0]!, c.descricao)) {
      const mais = l.map((p) => p.texto).join(' ')
      // Uma linha que não começa por "Para:", "De:"… é a continuação da anterior.
      atual.original += (/^\p{Lu}[\p{L}\s]*: /u.test(mais) || atual.arredondamento ? SEPARADOR : ' ') + mais
    }
  })

  const { conta, poupanca } = seccoes
  if (conta.length === 0) throw new Error('Este extrato do Revolut não tem movimentos da conta.')
  for (const lista of [conta, poupanca]) {
    lista.slice(1).forEach((l, i) => conferir(lista[i]!.saldo, [l.valor], l.saldo, `o movimento de ${l.data.split('-').reverse().join('/')} do Revolut`))
  }
  return {
    origem: 'revolut',
    ficheiro,
    inicio: inicio ?? conta.reduce((m, l) => (l.data < m ? l.data : m), fim),
    fim,
    saldoInicial: conta[0]!.saldo - conta[0]!.valor,
    saldoFinal: conta.at(-1)!.saldo,
    linhas: conta.map(({ saldo: _, ...l }) => ({ ...l, original: arrumarRevolut(l.original) })),
    poupanca: poupanca.length ? { data: fim, saldo: poupanca.at(-1)!.saldo } : null,
  }
}

/** Fica só o que identifica o movimento. O número do cartão não faz falta. */
const arrumarRevolut = (t: string) => {
  const partes = t.split(SEPARADOR).filter((p, i) => i === 0 || /^(Para|De|Referência): /.test(p))
  // Com um separador garantido, sabe-se sempre que o texto veio do Revolut.
  return partes.length > 1 ? partes.join(SEPARADOR) : partes[0] + SEPARADOR.trimEnd()
}

function linhasCsv(texto: string): string[][] {
  const linhas: string[][] = [[]]
  let campo = ''
  let aspas = false
  const t = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (aspas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++ } else if (c === '"') aspas = false
      else campo += c
    } else if (c === '"') aspas = true
    else if (c === ',' || c === '\n') {
      linhas.at(-1)!.push(campo)
      campo = ''
      if (c === '\n') linhas.push([])
    } else campo += c
  }
  linhas.at(-1)!.push(campo)
  return linhas.filter((l) => l.some((c) => c.trim()))
}

export function lerRevolutCsv(ficheiro: string, texto: string): Extrato {
  const [cabecalho = [], ...resto] = linhasCsv(texto)
  const nomes = cabecalho.map(normalizar)
  const coluna = (oque: string, ...opcoes: string[]) => {
    const i = nomes.findIndex((n) => opcoes.includes(n))
    if (i < 0) throw new Error(`Este CSV não é um extrato do Revolut: falta a coluna "${oque}".`)
    return i
  }
  const c = {
    produto: coluna('Produto', 'product', 'produto'),
    inicio: coluna('Data de início', 'started date', 'data de inicio'),
    fim: coluna('Data de conclusão', 'completed date', 'data de conclusao'),
    descricao: coluna('Descrição', 'description', 'descricao'),
    montante: coluna('Montante', 'amount', 'montante'),
    comissao: coluna('Comissão', 'fee', 'comissao'),
    moeda: coluna('Moeda', 'currency', 'moeda'),
    estado: coluna('Estado', 'state', 'estado'),
    saldo: coluna('Saldo', 'balance', 'saldo'),
  }
  const euros = (t: string) => {
    if (!/^-?\d+(\.\d+)?$/.test(t.trim())) throw new Error(`Não percebi o valor "${t}" do CSV do Revolut. Nada foi importado.`)
    return eurosParaCentimos(Number(t))
  }
  const dia = (t: string) => {
    const d = t.slice(0, 10)
    return dataValida(d) ? d : null
  }
  const linhas: (LinhaExtrato & { saldo: Centimos | null })[] = []
  let poupanca: Extrato['poupanca'] = null
  for (const l of resto) {
    const v = (i: number) => (l[i] ?? '').trim()
    if (v(c.moeda) !== 'EUR') throw new Error('O CSV tem movimentos noutra moeda, que a app não sabe tratar.')
    if (/^(revert|recus|declin|fail|falh|cancel)/.test(normalizar(v(c.estado)))) continue
    const data = dia(v(c.inicio))
    if (!data) throw new Error(`Não percebi a data "${v(c.inicio)}" do CSV do Revolut. Nada foi importado.`)
    const saldo = v(c.saldo) ? euros(v(c.saldo)) : null
    const concluido = dia(v(c.fim))
    if (!/^(current|atual|conta corrente|corrente)/.test(normalizar(v(c.produto)))) {
      if (saldo !== null && concluido) poupanca = { data: concluido, saldo }
      continue
    }
    linhas.push({
      data,
      outrasDatas: concluido && concluido !== data ? [concluido] : [],
      original: v(c.descricao) + SEPARADOR.trimEnd(),
      valor: euros(v(c.montante)) - euros(v(c.comissao) || '0'),
      saldo,
      pendente: !concluido || saldo === null,
      arredondamento: /^(Para EUR|To EUR)/i.test(v(c.descricao)),
    })
  }
  const feitos = linhas.filter((l) => l.saldo !== null)
  if (feitos.length === 0) throw new Error('Este CSV do Revolut não tem movimentos da conta.')
  const saldoInicial = feitos[0]!.saldo! - feitos[0]!.valor
  conferir(saldoInicial, feitos.map((l) => l.valor), feitos.at(-1)!.saldo!, 'o CSV do Revolut')
  // Período: datas de conclusão, porque é por elas que o Revolut escolhe os movimentos.
  const datas = linhas.map((l) => l.outrasDatas[0] ?? l.data).sort()
  return {
    origem: 'revolut',
    ficheiro,
    inicio: datas[0]!,
    fim: datas.at(-1)!,
    saldoInicial,
    saldoFinal: linhas.reduce((s, l) => s + l.valor, saldoInicial),
    linhas: linhas.map(({ saldo: _, ...l }) => l).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)),
    poupanca,
  }
}

// ---------- Texto colado ----------

export interface LinhaColada {
  texto: string
  /** `null` se a linha não foi percebida. */
  movimento: { data: DataISO; descricao: string; valor: Centimos } | null
}

/** Lê linhas como `12/12 Loja 23,40`. Sem sinal é uma despesa; com `+` é uma entrada. */
export function lerColado(texto: string, hoje: DataISO): LinhaColada[] {
  return texto.split(/\r?\n/).map((t) => t.trim()).filter(Boolean).map((t) => {
    const m = t.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?\s+(.+?)\s+([+\-−–]?\s?(?:\d{1,3}(?:[. ]\d{3})+|\d+)(?:[.,]\d{1,2})?)\s*€?$/)
    if (!m) return { texto: t, movimento: null }
    const mmdd = `${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
    let data = `${m[3] ? m[3].padStart(4, '20') : hoje.slice(0, 4)}-${mmdd}`
    // Sem ano escrito é a data mais recente que já passou.
    if (!m[3] && data > somarDias(hoje, 1)) data = `${Number(hoje.slice(0, 4)) - 1}-${mmdd}`
    const valor = lerValor(m[5]!)
    if (!dataValida(data) || !valor) return { texto: t, movimento: null }
    return { texto: t, movimento: { data, descricao: m[4]!, valor: m[5]!.startsWith('+') ? valor : -Math.abs(valor) } }
  })
}
