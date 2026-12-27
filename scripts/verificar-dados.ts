/**
 * Verificação local com os dados reais, usando o mesmo leitor da app. Lê a pasta `Dados`
 * e a tabela de controlo do prompt, que nunca entram no repositório. Não grava nem envia nada.
 *
 * Opcional: caminho de uma cópia do Excel aberta e guardada no Excel, para comparar
 * também com os totais que ele próprio calculou.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fundoEmergencia, mediaCiclosCompletos } from '../src/calculo/analise.ts'
import { formatarPercentagem, formatarValor, lerValor } from '../src/calculo/dinheiro.ts'
import { lerGestor } from '../src/importacao/excel.ts'
import { proporRegras } from '../src/importacao/regras.ts'
import { verificar } from '../src/importacao/verificacao.ts'

const raiz = join(import.meta.dirname, '..')
const pasta = ['Dados', 'dados'].map((p) => join(raiz, p)).find(existsSync)
if (!pasta) throw new Error('Não encontrei a pasta Dados.')
const nomeExcel = readdirSync(pasta).find((f) => /^Gestor_Financas.*\.xlsx$/i.test(f))
if (!nomeExcel) throw new Error('Não encontrei o Excel Gestor_Financas na pasta Dados.')

let falhas = 0
const conferir = (ok: boolean, texto: string) => {
  if (!ok) falhas++
  console.log(`${ok ? 'OK    ' : 'FALHA '} ${texto}`)
}

const excel = lerGestor(readFileSync(join(pasta, nomeExcel)))
const recalculado = process.argv[2] ? lerGestor(readFileSync(process.argv[2])) : null
if (recalculado) {
  conferir(JSON.stringify(recalculado.movimentos) === JSON.stringify(excel.movimentos), 'a cópia recalculada tem os mesmos movimentos')
  conferir(recalculado.totaisExcel !== null, 'a cópia tem os totais calculados pelo Excel')
}
for (const a of excel.avisos) conferir(false, a)

const v = verificar({ ...excel, totaisExcel: recalculado?.totaisExcel ?? excel.totaisExcel })
conferir(v.foraDeCiclo === 0, `${excel.movimentos.length} movimentos em ${v.ciclos.length} ciclos, nenhum de fora`)
for (const c of v.ciclos) {
  const { etiqueta } = c.ciclo
  for (const s of c.saldos) conferir(s.diferenca === 0, `${etiqueta}: saldo ${s.conta}, diferença ${formatarValor(s.diferenca)}`)
  conferir(c.saldos.length === 2, `${etiqueta}: saldos das duas contas conferidos`)
  if (c.diferencas) {
    for (const d of c.diferencas) conferir(false, `${etiqueta}: ${d.rotulo} ${formatarValor(d.app)}, no Excel ${formatarValor(d.excel)}`)
    conferir(c.diferencas.length === 0, `${etiqueta}: ${c.comparados} totais e categorias iguais aos do Excel`)
  }
  const r = c.resumo
  if (r.resultadoCaixa + r.internos + r.neutros + r.porClassificar !== r.variacaoSaldo) conferir(false, `${etiqueta}: a caixa não explica a variação do saldo`)
}

// Valores de controlo: linhas `| ciclo | receitas | ... |` do prompt.
const prompt = readdirSync(raiz).find((f) => /^PROMPT.*\.md$/i.test(f))
let controlos = 0
for (const linha of prompt ? readFileSync(join(raiz, prompt), 'utf8').split(/\r?\n/) : []) {
  const col = linha.split('|').map((x) => x.trim()).slice(1, -1)
  if (col.length !== 8 || !/^[a-z]{3}-\d\d$/.test(col[0]!)) continue
  controlos++
  const r = v.ciclos.find((c) => c.ciclo.etiqueta === col[0])?.resumo
  if (!r) {
    conferir(false, `${col[0]}: ciclo em falta`)
    continue
  }
  const pares: [string, number, string][] = [
    ['receitas', r.receitas, col[1]!],
    ['despesas', r.despesasCorrentes, col[2]!],
    ['sobra', r.sobra, col[3]!],
    ['casa', r.projetoCasa, col[5]!],
    ['investimento', r.investimento, col[6]!],
    ['caixa', r.resultadoCaixa, col[7]!],
  ]
  const erros = pares.filter(([, app, esperado]) => app !== lerValor(esperado)).map(([n, app, e]) => `${n}: ${formatarValor(app)} em vez de ${e}`)
  const taxa = formatarPercentagem(r.taxaPoupanca)
  if (taxa !== col[4]) erros.push(`taxa: ${taxa} em vez de ${col[4]}`)
  conferir(erros.length === 0, `${col[0]}: valores de controlo${erros.length ? ` — ${erros.join('; ')}` : ''}`)
}
conferir(controlos > 0, `${controlos} ciclos comparados com a tabela de controlo`)

const resumos = new Map(v.ciclos.map((c) => [c.ciclo.etiqueta, c.resumo]))
const essenciais = mediaCiclosCompletos(excel.ciclos, resumos, (r) => r.necessidades)
if (essenciais !== null) {
  console.log(`\nMédia das essenciais ${formatarValor(essenciais)}; alvo ${formatarValor(fundoEmergencia(essenciais, 0, excel.metas.mesesFundoEmergencia).alvo)}`)
}
const { propostas, ambiguas } = proporRegras(excel.movimentos, excel.categorias)
console.log(`Regras: ${propostas.filter((p) => !p.duvida).length} seguras, ${propostas.filter((p) => p.duvida).length} a confirmar, ${ambiguas.length} ambíguas`)
console.log(`Poupanças: ${excel.poupancas.length}; planos de investimento: ${excel.planos.length}`)
console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} verificações falharam.`)
process.exitCode = falhas === 0 ? 0 : 1
