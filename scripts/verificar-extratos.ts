/**
 * Verificação local da importação de extratos com os dados reais da pasta `Dados`,
 * que nunca entram no repositório. Não grava nem envia nada.
 *
 * Com `--detalhes` mostra os movimentos que explicam cada diferença.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Movimento } from '../src/armazenamento/bd.ts'
import { formatarValor } from '../src/calculo/dinheiro.ts'
import { lerGestor } from '../src/importacao/excel.ts'
import { lerExtrato, type Extrato } from '../src/importacao/extratos.ts'
import { planear, type EstadoApp, type Plano } from '../src/importacao/plano.ts'
import { proporRegras } from '../src/importacao/regras.ts'

const raiz = join(import.meta.dirname, '..')
const pasta = ['Dados', 'dados'].map((p) => join(raiz, p)).find(existsSync)!
const detalhes = process.argv.includes('--detalhes')
let falhas = 0
const conferir = (ok: boolean, texto: string) => {
  if (!ok) falhas++
  console.log(`${ok ? 'OK    ' : 'FALHA '} ${texto}`)
}
const mostrar = (m: { data: string; valor: number }, texto: string) => detalhes && console.log(`         ${m.data} ${formatarValor(m.valor)} ${texto}`)

const excel = lerGestor(readFileSync(join(pasta, readdirSync(pasta).find((f) => /^Gestor_Financas.*\.xlsx$/i.test(f))!)))
const historico = excel.movimentos.map(({ linha, ...m }): Movimento => ({
  ...m, id: `x${linha}`, ordem: linha, descricaoOriginal: null, classificadoPor: 'excel', pendente: false, importacaoId: 'excel',
}))
const app: EstadoApp = { movimentos: historico, regras: [], saldos: excel.saldos, poupancas: excel.poupancas }

const pastaExtratos = join(pasta, readdirSync(pasta).find((f) => /^extratos$/i.test(f))!)
const extratos: Extrato[] = []
for (const f of readdirSync(pastaExtratos).filter((n) => /^[^~.].*\.(xlsx|pdf|csv)$/i.test(n))) {
  const e = await lerExtrato(f, readFileSync(join(pastaExtratos, f)))
  extratos.push(e)
  console.log(`${e.origem} ${e.inicio} a ${e.fim}: ${e.linhas.length} movimentos, ${e.linhas.filter((l) => l.pendente).length} pendentes, saldo final ${formatarValor(e.saldoFinal)}`)
}

function resumir(titulo: string, p: Plano) {
  console.log(`\n${titulo}: ${p.novos.length} novos, ${p.repetidos} repetidos, ${p.jaSomados} já somados, ${p.confirmados.length} confirmados, ${p.removidos.length} removidos, ${p.duvidas.length} dúvidas`)
  for (const a of p.avisos) console.log(`  aviso: ${a}`)
  for (const d of p.duvidas) mostrar(d.linha, `[dúvida: ${d.decisao}] ${d.linha.original} <> ${d.existente.data} ${d.existente.descricao}`)
  for (const m of p.novos) mostrar(m, `[novo] ${m.descricaoOriginal}`)
  for (const r of p.reconciliacoes) {
    const explicada = r.app !== null && r.app - r.extrato === r.semPar.reduce((s, m) => s + m.valor, 0)
    conferir(explicada, `${r.conta} a ${r.data}: extrato ${formatarValor(r.extrato)}, app ${r.app === null ? '–' : formatarValor(r.app)}; ${r.semPar.length} sem par`)
    for (const m of r.semPar) mostrar(m, `[sem par] ${m.descricao}`)
  }
}
function aplicar(estado: EstadoApp, p: Plano): EstadoApp {
  const fora = new Set(p.removidos.map((m) => m.id))
  const mudados = new Map(p.alterados.map((a) => [a.id, a.depois]))
  return { ...estado, movimentos: [...estado.movimentos.filter((m) => !fora.has(m.id)).map((m) => ({ ...m, ...mudados.get(m.id) })), ...p.novos], poupancas: [...estado.poupancas, ...p.poupancas] }
}

for (const e of extratos) resumir(`Só ${e.origem} até ${e.fim}`, planear([e], app))
const todos = planear(extratos, app)
resumir('Todos juntos', todos)
conferir(todos.novos.length === 0, 'o histórico do Excel já tem todos os movimentos dos extratos')
const segunda = planear(extratos, aplicar(app, todos))
conferir(segunda.novos.length + segunda.duvidas.length + segunda.alterados.length === 0, 'importar outra vez os mesmos extratos não muda nada')

// Ensaio: esconder o fim do histórico e pedir aos extratos para o refazer.
const corte = '2026-11-26'
const curto: EstadoApp = { ...app, movimentos: historico.filter((m) => m.data < corte) }
const base = aplicar(curto, planear(extratos.filter((e) => e.fim < corte), curto))
const aprendidas = proporRegras(base.movimentos, excel.categorias).propostas
const seguras = aprendidas.filter((p) => !p.duvida)
console.log(`\nEnsaio: histórico até ${corte}, ${seguras.length} regras seguras de ${aprendidas.length}`)
const refeito = planear(extratos, { ...base, regras: seguras })
resumir('Refazer o resto', refeito)
const final = aplicar(base, refeito).movimentos.filter((m) => m.data >= corte)
const chave = (m: Movimento) => `${m.conta}|${m.data}|${m.valor}`
const esperado = new Map<string, Movimento[]>()
for (const m of todos.alterados) {
  const inteiro = { ...historico.find((h) => h.id === m.id)!, ...m.depois }
  esperado.set(chave(inteiro), [...(esperado.get(chave(inteiro)) ?? []), inteiro])
}
let certas = 0, erradas = 0, porClassificar = 0, extra = 0
for (const m of final) {
  if (/^Para EUR Poupan/.test(m.descricaoOriginal ?? '')) continue
  const iguais = esperado.get(chave(m)) ?? []
  const i = iguais.findIndex((h) => h.descricaoOriginal === m.descricaoOriginal)
  if (i < 0) { extra++; mostrar(m, `[a mais] ${m.descricaoOriginal}`); continue }
  const [h] = iguais.splice(i, 1)
  if (m.categoria === null) { porClassificar++; mostrar(m, `[por classificar] ${m.descricaoOriginal} (${h!.categoria})`) }
  else if (m.categoria === h!.categoria) certas++
  else { erradas++; console.log(`         ${m.data} ${formatarValor(m.valor)} [regra errada] ${m.descricao}: ${m.categoria} em vez de ${h!.categoria}`) }
}
conferir(extra === 0, `${extra} movimentos a mais`)
console.log(`Classificação: ${certas} certas, ${erradas} erradas, ${porClassificar} por classificar`)
const todas = proporRegras(aplicar(app, todos).movimentos, excel.categorias)
console.log(`Regras com os extratos: ${todas.propostas.filter((p) => !p.duvida).length} seguras, ${todas.propostas.filter((p) => p.duvida).length} a confirmar, ${todas.ambiguas.length} ambíguas`)
if (detalhes) for (const p of todas.propostas) console.log(`   ${p.texto} [${p.id}] → ${p.categoria} ${p.vezes}x ${p.duvida}`)
console.log(falhas === 0 ? '\nTudo certo.' : `\n${falhas} verificações falharam.`)
process.exitCode = falhas === 0 ? 0 : 1
