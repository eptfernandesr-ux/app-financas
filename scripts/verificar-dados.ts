/**
 * Verificação local com os dados reais. Lê a pasta `Dados` e a tabela de controlo do
 * prompt, que nunca entram no repositório. Não grava nem envia nada.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diferencaReconciliacao, fundoEmergencia, mediaCiclosCompletos } from '../src/calculo/analise.ts'
import { validarCiclos } from '../src/calculo/ciclos.ts'
import { dataDeSerieExcel, etiquetaDoCiclo } from '../src/calculo/datas.ts'
import { eurosParaCentimos, formatarPercentagem, formatarValor, lerValor } from '../src/calculo/dinheiro.ts'
import { agruparPorCiclo, mapaDeTipos, resumir, type Resumo } from '../src/calculo/totais.ts'
import { TIPOS, type Categoria, type Ciclo, type MovimentoCalculo, type Tipo } from '../src/calculo/tipos.ts'
import { lerXlsx, type Folha } from '../src/ficheiros/xlsx.ts'

const raiz = join(import.meta.dirname, '..')
const pasta = ['Dados', 'dados'].map((p) => join(raiz, p)).find(existsSync)
if (!pasta) throw new Error('Não encontrei a pasta Dados.')
const nomeExcel = readdirSync(pasta).find((f) => /^Gestor_Financas.*\.xlsx$/i.test(f))
if (!nomeExcel) throw new Error('Não encontrei o Excel Gestor_Financas na pasta Dados.')

const folhas = lerXlsx(readFileSync(join(pasta, nomeExcel)))
const folha = (nome: string): Folha => {
  const f = folhas.get(nome)
  if (!f) throw new Error(`Falta a folha ${nome}.`)
  return f
}
let falhas = 0
const conferir = (ok: boolean, texto: string) => {
  if (!ok) falhas++
  console.log(`${ok ? 'OK    ' : 'FALHA '} ${texto}`)
}

const categorias: Categoria[] = []
for (const [linha, c] of folha('Categorias')) {
  const tipo = c.get('B')
  if (linha >= 2 && c.has('A') && TIPOS.includes(tipo as Tipo)) categorias.push({ nome: String(c.get('A')), tipo: tipo as Tipo })
}
const tipos = mapaDeTipos(categorias)

const movimentos: MovimentoCalculo[] = []
for (const [linha, c] of folha('Movimentos')) {
  const data = c.get('A')
  const valor = c.get('D')
  if (linha < 2 || typeof data !== 'number' || typeof valor !== 'number') continue
  const categoria = c.has('E') ? String(c.get('E')) : null
  if (categoria !== null && !tipos.has(categoria)) conferir(false, `linha ${linha}: categoria desconhecida`)
  movimentos.push({ data: dataDeSerieExcel(data), conta: String(c.get('B')), valor: eurosParaCentimos(valor), categoria })
}

const definicoes = folha('Definições')
const ciclos: Ciclo[] = []
for (let l = 6; l <= 17; l++) {
  const inicio = definicoes.get(l)?.get('B')
  const fim = definicoes.get(l)?.get('C')
  if (typeof inicio !== 'number') continue
  const data = dataDeSerieExcel(inicio)
  ciclos.push({ etiqueta: etiquetaDoCiclo(data), inicio: data, fim: typeof fim === 'number' ? dataDeSerieExcel(fim) : null })
}
// O fim do último ciclo é provisório no Excel; na app fica em curso.
ciclos.at(-1)!.fim = null
conferir(validarCiclos(ciclos).length === 0, `${ciclos.length} ciclos seguidos, sem falhas nem sobreposições`)

const { porCiclo, foraDeCiclo } = agruparPorCiclo(movimentos, ciclos)
conferir(foraDeCiclo.length === 0, `${movimentos.length} movimentos, todos dentro de um ciclo`)
const resumos = new Map<string, Resumo>([...porCiclo].map(([e, m]) => [e, resumir(m, tipos)]))

// Valores de controlo: linhas `| jun-26 | 2 718,42 | ... |` do prompt.
const prompt = readdirSync(raiz).find((f) => /^PROMPT.*\.md$/i.test(f))
let controlos = 0
if (prompt) {
  for (const linha of readFileSync(join(raiz, prompt), 'utf8').split(/\r?\n/)) {
    const col = linha.split('|').map((x) => x.trim()).slice(1, -1)
    if (col.length !== 8 || !/^[a-z]{3}-\d\d$/.test(col[0]!)) continue
    controlos++
    const r = resumos.get(col[0]!)
    if (!r) {
      conferir(false, `${col[0]}: ciclo em falta`)
      continue
    }
    const obtidos = [r.receitas, r.despesasCorrentes, r.sobra, r.projetoCasa, r.investimento, r.resultadoCaixa]
    const esperados = [col[1], col[2], col[3], col[5], col[6], col[7]].map((x) => lerValor(x!))
    const nomes = ['receitas', 'despesas', 'sobra', 'casa', 'XTB', 'caixa']
    const erros = nomes.flatMap((n, i) =>
      obtidos[i] === esperados[i] ? [] : [`${n}: ${formatarValor(obtidos[i]!)} em vez de ${col[[1, 2, 3, 5, 6, 7][i]!]}`],
    )
    const taxa = formatarPercentagem(r.taxaPoupanca)
    if (taxa !== col[4]) erros.push(`taxa: ${taxa} em vez de ${col[4]}`)
    conferir(erros.length === 0, `${col[0]}: valores de controlo${erros.length ? ` — ${erros.join('; ')}` : ''}`)
  }
}
conferir(controlos > 0, `${controlos} ciclos comparados com a tabela de controlo`)

// Saldos por conta: BPI nas colunas B/E, Revolut em G/J.
for (const [conta, colInicial, colFinal] of [['BPI conjunta', 'B', 'E'], ['Revolut', 'G', 'J']] as const) {
  let saldo = eurosParaCentimos(Number(definicoes.get(31)?.get(colInicial)))
  ciclos.forEach((c, i) => {
    const final = eurosParaCentimos(Number(definicoes.get(31 + i)?.get(colFinal)))
    const dif = diferencaReconciliacao(saldo, porCiclo.get(c.etiqueta)!.filter((m) => m.conta === conta), final)
    conferir(dif === 0, `${c.etiqueta}: saldo ${conta}, diferença ${formatarValor(dif)}`)
    saldo = final
  })
}
for (const [e, r] of resumos) {
  if (r.resultadoCaixa + r.internos + r.neutros + r.porClassificar !== r.variacaoSaldo) conferir(false, `${e}: a caixa não explica a variação do saldo`)
}

const essenciais = mediaCiclosCompletos(ciclos, resumos, (r) => r.necessidades)
if (essenciais !== null) console.log(`\nMédia das essenciais ${formatarValor(essenciais)}; alvo ${formatarValor(fundoEmergencia(essenciais, 0, 6).alvo)}`)
console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} verificações falharam.`)
process.exitCode = falhas === 0 ? 0 : 1
