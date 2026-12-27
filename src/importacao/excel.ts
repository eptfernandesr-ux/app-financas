import { emCurso, validarCiclos } from '../calculo/ciclos.ts'
import { dataDeSerieExcel, etiquetaDoCiclo } from '../calculo/datas.ts'
import { eurosParaCentimos } from '../calculo/dinheiro.ts'
import { METAS_INICIAIS, TIPOS, type Categoria, type Centimos, type Ciclo, type DataISO, type Metas, type Tipo } from '../calculo/tipos.ts'
import { lerXlsx, type Folha } from '../ficheiros/xlsx.ts'

export interface MovimentoExcel {
  linha: number
  data: DataISO
  conta: string
  descricao: string
  valor: Centimos
  categoria: string | null
  tipoManual: Tipo | null
  nota: string
}
export interface CategoriaExcel extends Categoria {
  /** Texto livre da coluna "Regra / exemplos". */
  exemplos: string
}
export interface SaldoCiclo {
  conta: string
  ciclo: string
  inicial: Centimos
  final: Centimos
  /** O saldo final é deste dia, se o ciclo ainda estiver em curso. */
  ate?: DataISO
}
export interface SaldoPoupanca {
  conta: string
  data: DataISO | null
  saldo: Centimos
  /** Extrato de onde veio; sem isto veio do Excel. */
  importacaoId?: string
}
export interface PlanoInvestimento {
  categoria: string
  aporteMensal: Centimos | null
  valorMercado: Centimos | null
  data: DataISO | null
  /** Fração: 0.1 = 10%. */
  rentabilidade: number | null
}
export interface ConteudoExcel {
  movimentos: MovimentoExcel[]
  categorias: CategoriaExcel[]
  ciclos: (Ciclo & { nota: string })[]
  metas: Metas
  saldos: SaldoCiclo[]
  poupancas: SaldoPoupanca[]
  planos: PlanoInvestimento[]
  /** Totais guardados na folha Análise: ciclo → rótulo → cêntimos. `null` se o Excel não os guardou. */
  totaisExcel: Map<string, Map<string, Centimos>> | null
  /** Coisas que não foram lidas como esperado. Mostrar sempre. */
  avisos: string[]
}

const texto = (f: Folha, linha: number, coluna: string) => String(f.get(linha)?.get(coluna) ?? '').trim()
const numero = (f: Folha, linha: number, coluna: string) => {
  const v = f.get(linha)?.get(coluna)
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}
const data = (f: Folha, linha: number, coluna: string) => {
  const n = numero(f, linha, coluna)
  return n === null ? null : dataDeSerieExcel(n)
}
const linhas = (f: Folha) => [...f.keys()].sort((a, b) => a - b)
const procurar = (f: Folha, teste: (a: string, linha: number) => boolean) => linhas(f).find((l) => teste(texto(f, l, 'A'), l))

export function lerGestor(ficheiro: Uint8Array): ConteudoExcel {
  const folhas = lerXlsx(ficheiro)
  const folha = (nome: string) => {
    const f = folhas.get(nome)
    if (!f) throw new Error(`Falta a folha "${nome}". Confirma que escolheste o Excel do Gestor de Finanças.`)
    return f
  }
  const avisos: string[] = []

  const fCategorias = folha('Categorias')
  const categorias: CategoriaExcel[] = []
  for (const l of linhas(fCategorias)) {
    const nome = texto(fCategorias, l, 'A')
    const tipo = texto(fCategorias, l, 'B')
    if (l < 2 || !nome || !tipo) continue
    if (!TIPOS.includes(tipo as Tipo)) avisos.push(`Categorias, linha ${l}: o tipo "${tipo}" não existe.`)
    else if (categorias.some((c) => c.nome === nome)) avisos.push(`Categorias, linha ${l}: "${nome}" está repetida.`)
    else categorias.push({ nome, tipo: tipo as Tipo, exemplos: texto(fCategorias, l, 'C') })
  }
  const tipos = new Map(categorias.map((c) => [c.nome, c.tipo]))

  const fMov = folha('Movimentos')
  const cabecalho = ['Data', 'Conta', 'Descrição', 'Valor', 'Categoria', 'Tipo']
  cabecalho.forEach((c, i) => {
    if (!texto(fMov, 1, 'ABCDEF'[i]!).startsWith(c)) throw new Error(`A folha Movimentos não tem a coluna "${c}" no sítio esperado.`)
  })
  const movimentos: MovimentoExcel[] = []
  for (const l of linhas(fMov)) {
    if (l < 2 || !['A', 'B', 'C', 'D', 'E'].some((c) => texto(fMov, l, c))) continue
    const dia = data(fMov, l, 'A')
    const valor = numero(fMov, l, 'D')
    const conta = texto(fMov, l, 'B')
    if (dia === null || valor === null || !conta) {
      avisos.push(`Movimentos, linha ${l}: falta a data, a conta ou o valor. Não foi lida.`)
      continue
    }
    let categoria: string | null = texto(fMov, l, 'E') || null
    if (categoria !== null && !tipos.has(categoria)) {
      avisos.push(`Movimentos, linha ${l}: a categoria "${categoria}" não existe. Fica por classificar.`)
      categoria = null
    }
    // A coluna Tipo é uma fórmula; só conta se alguém escreveu lá outro tipo.
    const tipo = texto(fMov, l, 'F') as Tipo
    const manual = TIPOS.includes(tipo) && categoria !== null && tipo !== tipos.get(categoria)
    movimentos.push({
      linha: l,
      data: dia,
      conta,
      descricao: texto(fMov, l, 'C'),
      valor: eurosParaCentimos(valor),
      categoria,
      tipoManual: manual ? tipo : null,
      nota: texto(fMov, l, 'H'),
    })
  }
  if (movimentos.length === 0) throw new Error('A folha Movimentos não tem movimentos.')
  const ultimaData = movimentos.reduce((m, x) => (x.data > m ? x.data : m), '')

  const fDef = folha('Definições')
  const ciclos: ConteudoExcel['ciclos'] = []
  const inicioCiclos = procurar(fDef, (a) => a.startsWith('Ciclo (etiqueta)'))
  if (inicioCiclos === undefined) throw new Error('Não encontrei a lista de ciclos na folha Definições.')
  for (let l = inicioCiclos + 1; ; l++) {
    const inicio = data(fDef, l, 'B')
    if (inicio === null) break
    const fim = data(fDef, l, 'C')
    // Fim posterior ao último movimento é provisório: o ciclo está em curso.
    ciclos.push({ etiqueta: etiquetaDoCiclo(inicio), inicio, fim: fim !== null && fim <= ultimaData ? fim : null, nota: texto(fDef, l, 'F') })
  }
  if (ciclos.length === 0) throw new Error('A folha Definições não tem ciclos.')
  avisos.push(...validarCiclos(ciclos))
  if (!ciclos.some(emCurso)) avisos.push('Nenhum ciclo está em curso.')

  const parametro = (inicio: string) => {
    const l = procurar(fDef, (a) => a.startsWith(inicio))
    return l === undefined ? null : numero(fDef, l, 'B')
  }
  const alertaEuros = parametro('Alerta vermelho: subida mínima face ao ciclo anterior (€)')
  const metas: Metas = {
    alertaMinimo: alertaEuros === null ? METAS_INICIAIS.alertaMinimo : eurosParaCentimos(alertaEuros),
    alertaPercentagem: parametro('Alerta vermelho: subida mínima face ao ciclo anterior (%)') ?? METAS_INICIAIS.alertaPercentagem,
    taxaPoupanca: parametro('Meta de taxa de poupança') ?? METAS_INICIAIS.taxaPoupanca,
    necessidades: parametro('Meta 50/30/20: necessidades') ?? METAS_INICIAIS.necessidades,
    despesas: parametro('Meta 50/30/20: despesas') ?? METAS_INICIAIS.despesas,
    mesesFundoEmergencia: parametro('Fundo de emergência') ?? METAS_INICIAIS.mesesFundoEmergencia,
  }

  return {
    movimentos,
    categorias,
    ciclos,
    metas,
    saldos: lerSaldos(fDef, ciclos, [...new Set(movimentos.map((m) => m.conta))], avisos),
    poupancas: lerPoupancas(folhas.get('Poupança'), avisos),
    planos: lerPlanos(folhas.get('Investimentos'), tipos, avisos),
    totaisExcel: lerTotais(folhas.get('Análise'), ciclos),
    avisos,
  }
}

/** Saldos dos extratos no fim de cada ciclo. O saldo inicial só está escrito no primeiro. */
function lerSaldos(f: Folha, ciclos: readonly Ciclo[], contas: string[], avisos: string[]): SaldoCiclo[] {
  const cab = procurar(f, (a, l) => a === 'Ciclo' && /saldo inicial/.test(texto(f, l, 'B')))
  const saldos: SaldoCiclo[] = []
  for (const conta of contas) {
    const coluna = (parte: string) =>
      cab === undefined ? undefined
        : [...f.get(cab)!].find(([, v]) => {
            const [prefixo, resto] = String(v).split(': ')
            return conta.startsWith(prefixo!) && resto === parte
          })?.[0]
    const colInicial = coluna('saldo inicial')
    const colFinal = coluna('saldo final (extrato)')
    let anterior = cab !== undefined && colInicial ? numero(f, cab + 1, colInicial) : null
    if (cab === undefined || !colFinal || anterior === null) {
      avisos.push(`Não encontrei os saldos de controlo da conta ${conta}.`)
      continue
    }
    for (const [i, c] of ciclos.entries()) {
      const final = numero(f, cab + 1 + i, colFinal)
      if (final === null) {
        avisos.push(`Falta o saldo final de ${c.etiqueta} da conta ${conta}.`)
        break
      }
      saldos.push({ conta, ciclo: c.etiqueta, inicial: eurosParaCentimos(anterior), final: eurosParaCentimos(final) })
      anterior = final
    }
  }
  return saldos
}

function lerPoupancas(f: Folha | undefined, avisos: string[]): SaldoPoupanca[] {
  const cab = f && procurar(f, (a, l) => a === 'Conta' && texto(f, l, 'B').startsWith('Saldo'))
  if (!f || cab === undefined) {
    avisos.push('Não encontrei os saldos das poupanças.')
    return []
  }
  const lista: SaldoPoupanca[] = []
  for (let l = cab + 1; texto(f, l, 'A') && texto(f, l, 'A') !== 'Total'; l++) {
    const saldo = numero(f, l, 'B')
    if (saldo !== null) lista.push({ conta: texto(f, l, 'A'), data: data(f, l, 'C'), saldo: eurosParaCentimos(saldo) })
  }
  return lista
}

function lerPlanos(f: Folha | undefined, tipos: ReadonlyMap<string, Tipo>, avisos: string[]): PlanoInvestimento[] {
  const planos: PlanoInvestimento[] = []
  for (const l of f ? linhas(f) : []) {
    const a = texto(f!, l, 'A')
    const n = numero(f!, l, 'B')
    const plano = planos.at(-1)
    if (a.startsWith('Categoria nos movimentos')) {
      const categoria = texto(f!, l, 'B')
      if (!tipos.has(categoria)) avisos.push(`Investimentos: a categoria "${categoria}" não existe.`)
      planos.push({ categoria, aporteMensal: null, valorMercado: null, data: null, rentabilidade: null })
    } else if (a.startsWith('TOTAL')) break
    else if (!plano || n === null) continue
    else if (a.startsWith('Aporte planeado')) plano.aporteMensal = eurosParaCentimos(n)
    else if (a.startsWith('Valor de mercado')) {
      plano.valorMercado = eurosParaCentimos(n)
      plano.data = data(f!, l, 'C')
    } else if (a.startsWith('Rentabilidade')) plano.rentabilidade = n
  }
  if (planos.length === 0) avisos.push('Não encontrei os planos de investimento.')
  return planos
}

/** Só existe se o ficheiro tiver sido aberto e guardado no Excel. */
function lerTotais(f: Folha | undefined, ciclos: readonly Ciclo[]): ConteudoExcel['totaisExcel'] {
  if (!f) return null
  const cab = linhas(f).find((l) => ciclos.some((c) => [...(f.get(l)?.values() ?? [])].includes(c.etiqueta)) && texto(f, l, 'B') === 'Tipo')
  if (cab === undefined) return null
  const totais = new Map<string, Map<string, Centimos>>()
  for (const c of ciclos) {
    const coluna = [...f.get(cab)!].find(([col, v]) => /^[C-N]$/.test(col) && v === c.etiqueta)?.[0]
    if (!coluna) return null
    const mapa = new Map<string, Centimos>()
    for (const l of linhas(f)) {
      const rotulo = texto(f, l, 'A')
      const v = numero(f, l, coluna)
      // As linhas de data e as percentagens não são dinheiro.
      if (l > cab && rotulo && v !== null && !/^(Início|Fim) do ciclo|^Taxa/.test(rotulo)) mapa.set(rotulo, eurosParaCentimos(v))
    }
    totais.set(c.etiqueta, mapa)
  }
  return totais
}
