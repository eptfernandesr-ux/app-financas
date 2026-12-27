import type { Movimento } from '../armazenamento/bd.ts'
import { diasEntre, somarDias } from '../calculo/datas.ts'
import type { Centimos, DataISO } from '../calculo/tipos.ts'
import type { SaldoCiclo, SaldoPoupanca } from './excel.ts'
import { saldoNoDia, type Extrato, type LinhaExtrato } from './extratos.ts'
import { classificar, type Regra } from './regras.ts'
import { lerTexto, normalizar, textoParaProcurar } from './textos.ts'

export interface Controlo {
  importacaoId: string
  conta: string
  data: DataISO
  /** Saldo do extrato no fim deste dia. */
  saldo: Centimos
}

export type Decisao = 'mesmo' | 'novo'
export interface Duvida {
  id: string
  conta: string
  linha: LinhaExtrato
  /** O movimento da app com o qual se parece. */
  existente: Movimento
  decisao: Decisao
}

export interface Reconciliacao {
  ficheiro: string
  conta: string
  data: DataISO
  extrato: Centimos
  /** Saldo da app nesse dia, já com esta importação. `null` se não houver saldo de partida. */
  app: Centimos | null
  /** Estão na app, no período do extrato, mas não aparecem nele. */
  semPar: Movimento[]
}

export interface Alteracao {
  id: string
  antes: Partial<Movimento>
  depois: Partial<Movimento>
}

export interface Plano {
  importacaoId: string
  ficheiros: string[]
  novos: Movimento[]
  /** Já estavam na app. */
  repetidos: number
  /** Arredondamentos que o Excel já tinha somado numa só linha. */
  jaSomados: number
  /** Pendentes que passaram a definitivos. */
  confirmados: Movimento[]
  /** Pendentes que desapareceram do extrato mais recente. */
  removidos: Movimento[]
  duvidas: Duvida[]
  alterados: Alteracao[]
  reconciliacoes: Reconciliacao[]
  controlos: Controlo[]
  poupancas: SaldoPoupanca[]
  avisos: string[]
}

export interface EstadoApp {
  movimentos: readonly Movimento[]
  regras: readonly Regra[]
  /** Do ciclo mais antigo para o mais recente: o primeiro de cada conta é o saldo de partida. */
  saldos: readonly SaldoCiclo[]
  poupancas:readonly SaldoPoupanca[]
}

const dia = (d: DataISO) => d.split('-').reverse().join('/')
/** Linha do Excel que junta vários arredondamentos. */
const eSoma = (m: Movimento) => m.descricaoOriginal === null && /arredondamento/i.test(m.descricao)

function semelhanca(l: LinhaExtrato, m: Movimento): number {
  const palavras = (t: string) => new Set(t.split(/[ |]+/).filter((p) => p.length > 1))
  const a = palavras(normalizar(l.original))
  const b = palavras(`${normalizar(m.descricao)} ${normalizar(m.descricaoOriginal ?? '')}`)
  return [...a].filter((p) => b.has(p)).length
}

export function contaDoExtrato(origem: Extrato['origem'], contas: Iterable<string>): string {
  return [...contas].find((c) => normalizar(c).split(' ').includes(origem)) ?? (origem === 'bpi' ? 'BPI' : 'Revolut')
}

/**
 * Compara os extratos com o que já está na app e diz o que mudaria. Não grava nada.
 * `decisoes` são as respostas do utilizador às dúvidas.
 */
export function planear(extratos: readonly Extrato[], app: EstadoApp, decisoes: ReadonlyMap<string, Decisao> = new Map()): Plano {
  const importacaoId = crypto.randomUUID()
  const plano: Plano = {
    importacaoId, ficheiros: extratos.map((e) => e.ficheiro), novos: [], repetidos: 0, jaSomados: 0, confirmados: [], removidos: [],
    duvidas: [], alterados: [], reconciliacoes: [], controlos: [], poupancas: [], avisos: [],
  }
  // Cópia de trabalho: cada extrato já vê o que o anterior acrescentou.
  const estado = new Map(app.movimentos.map((m) => [m.id, m]))
  const contas = new Set(app.movimentos.map((m) => m.conta))
  const acrescentados = new Set<string>()
  let ordem = app.movimentos.reduce((m, x) => Math.max(m, x.ordem), 0)

  const alterar = (m: Movimento, depois: Partial<Movimento>) => {
    const anterior = plano.alterados.find((a) => a.id === m.id)
    const antes = Object.fromEntries(Object.keys(depois).map((k) => [k, m[k as keyof Movimento]])) as Partial<Movimento>
    if (!acrescentados.has(m.id)) {
      if (anterior) Object.assign(anterior, { antes: { ...antes, ...anterior.antes }, depois: { ...anterior.depois, ...depois } })
      else plano.alterados.push({ id: m.id, antes, depois })
    }
    estado.set(m.id, { ...m, ...depois })
  }
  const saldoApp = (conta: string, ate: DataISO): Centimos | null => {
    const inicial = app.saldos.find((s) => s.conta === conta)?.inicial
    if (inicial === undefined) return null
    let s = inicial
    for (const m of estado.values()) if (m.conta === conta && m.data <= ate) s += m.valor
    return s
  }

  const porOrdem = [...extratos].sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : a.inicio < b.inicio ? -1 : 1))
  const pares: { extrato: Extrato; conta: string; emparelhados: Set<string> }[] = []

  porOrdem.forEach((extrato, n) => {
    const conta = contaDoExtrato(extrato.origem, contas)
    contas.add(conta)
    const daConta = [...estado.values()].filter((m) => m.conta === conta)
    const somas = daConta.filter(eSoma).sort((a, b) => (a.data < b.data ? -1 : 1))
    const livres = new Map(daConta.filter((m) => !eSoma(m)).map((m) => [m.id, m]))
    const emparelhados = new Set<string>()
    let porTratar = extrato.linhas.map((linha, i) => ({ linha, i }))
    const ultimaNaApp = daConta.reduce((m, x) => (x.data > m ? x.data : m), '')

    const juntar = (linha: LinhaExtrato, m: Movimento) => {
      livres.delete(m.id)
      emparelhados.add(m.id)
      const depois: Partial<Movimento> = {}
      // Guardar o texto do extrato: a próxima comparação é exata e as regras aprendem com ele.
      if (m.descricaoOriginal === null) depois.descricaoOriginal = linha.original
      if (m.pendente && !linha.pendente) {
        Object.assign(depois, { pendente: false, data: linha.data, valor: linha.valor, descricaoOriginal: linha.original })
        plano.confirmados.push({ ...m, ...depois })
      } else plano.repetidos++
      if (Object.keys(depois).length) alterar(m, depois)
    }
    /** Junta cada linha ao movimento mais parecido entre os que passam no teste. */
    const passar = (serve: (l: LinhaExtrato, m: Movimento) => boolean, linhas: (l: LinhaExtrato) => boolean) => {
      const hipoteses = porTratar.filter(({ linha }) => linhas(linha)).flatMap(({ linha, i }) =>
        [...livres.values()].filter((m) => serve(linha, m)).map((m) => ({ linha, i, m, nota: semelhanca(linha, m) })))
      hipoteses.sort((a, b) => b.nota - a.nota || a.i - b.i || a.m.ordem - b.m.ordem)
      const feitas = new Set<number>()
      for (const { linha, i, m } of hipoteses) {
        if (feitas.has(i) || !livres.has(m.id)) continue
        feitas.add(i)
        juntar(linha, m)
      }
      porTratar = porTratar.filter(({ i }) => !feitas.has(i))
    }

    const noPeriodo = (m: Movimento) => m.data >= extrato.inicio && m.data <= extrato.fim
    const mesmoTexto = (l: LinhaExtrato, m: Movimento) => m.descricaoOriginal !== null && normalizar(m.descricaoOriginal) === normalizar(l.original)
    const mesmoDia = (l: LinhaExtrato, m: Movimento) => m.data === l.data && m.valor === l.valor
    const normal = (l: LinhaExtrato) => !l.arredondamento

    // 1. Iguais em tudo; 2. mesma data e valor, com a descrição reescrita à mão ou pelo banco.
    passar((l, m) => mesmoDia(l, m) && mesmoTexto(l, m), () => true)
    passar(mesmoDia, normal)
    // Já ligados a este extrato, mas guardados com a data que o Excel usou.
    passar((l, m) => mesmoTexto(l, m) && m.valor === l.valor && (l.outrasDatas.includes(m.data) || (noPeriodo(m) && Math.abs(diasEntre(m.data, l.data)) <= 5)), normal)
    // 3. Pendentes que passaram a definitivos, talvez com outra data ou outro valor.
    const mesmoNome = (l: LinhaExtrato, m: Movimento) =>
      m.pendente && m.descricaoOriginal !== null && normalizar(lerTexto(m.descricaoOriginal).chave) === normalizar(lerTexto(l.original).chave)
    passar((l, m) => mesmoNome(l, m) && m.valor === l.valor && Math.abs(diasEntre(m.data, l.data)) <= 15, normal)
    passar((l, m) => mesmoNome(l, m) && m.data === l.data, normal)
    // 4. O Excel usou a outra data do mesmo extrato.
    passar((l, m) => m.importacaoId !== null && m.descricaoOriginal === null && (noPeriodo(m) || semelhanca(l, m) > 0) && m.valor === l.valor && l.outrasDatas.includes(m.data), normal)
    // O Excel juntou dois movimentos do mesmo dia numa só linha (ex.: comissão + imposto de selo).
    for (const m of [...livres.values()]) {
      if (m.descricaoOriginal !== null || m.importacaoId === null) continue
      const doDia = porTratar.filter(({ linha }) => linha.data === m.data && normal(linha))
      const par = doDia.flatMap((a, k) => doDia.slice(k + 1).map((b) => [a, b])).find(([a, b]) => a!.linha.valor + b!.linha.valor === m.valor)
      if (!par) continue
      livres.delete(m.id)
      emparelhados.add(m.id)
      plano.jaSomados += 2
      porTratar = porTratar.filter((x) => !par.includes(x))
    }

    // 5. Arredondamentos que o Excel somou numa só linha.
    const ultimaSoma = somas.at(-1)
    if (ultimaSoma) {
      const janela = porTratar.filter(({ linha }) => linha.arredondamento && linha.data <= ultimaSoma.data)
      const quantos = Number(ultimaSoma.descricao.match(/(\d+) movimentos?/)?.[1] ?? 0)
      // Se a soma aparecer inteira no extrato, sabe-se exatamente onde acaba.
      const anterior = somas.at(-2)?.data ?? extrato.inicio
      let depois = janela.length
      for (let fim = janela.length; quantos && fim >= quantos && janela[fim - quantos]!.linha.data >= anterior; fim--) {
        const soma = janela.slice(fim - quantos, fim).reduce((s, { linha }) => s + linha.valor, 0)
        if (soma === ultimaSoma.valor) { depois = fim; break }
      }
      const cobertos = new Set(janela.slice(0, depois).map(({ i }) => i))
      plano.jaSomados += cobertos.size
      porTratar = porTratar.filter(({ i }) => !cobertos.has(i))
    }
    passar((l, m) => mesmoDia(l, m) && /poupan/i.test(m.descricao), (l) => l.arredondamento)

    // 6. Mesmo valor em datas próximas, sem texto original para comparar: pergunta.
    const novas: LinhaExtrato[] = []
    for (const { linha, i } of porTratar) {
      const existente = linha.arredondamento ? undefined : [...livres.values()]
        .filter((m) => m.descricaoOriginal === null && m.valor === linha.valor && Math.abs(diasEntre(m.data, linha.data)) <= 5)
        .sort((a, b) => semelhanca(linha, b) - semelhanca(linha, a) || Math.abs(diasEntre(a.data, linha.data)) - Math.abs(diasEntre(b.data, linha.data)))[0]
      if (!existente) {
        novas.push(linha)
        continue
      }
      const id = `${extrato.ficheiro}|${n}|${i}`
      const decisao = decisoes.get(id) ?? (noPeriodo(existente) ? 'mesmo' : 'novo')
      plano.duvidas.push({ id, conta, linha, existente, decisao })
      if (decisao === 'mesmo') juntar(linha, existente)
      else {
        novas.push(linha)
        livres.delete(existente.id)
      }
    }

    // Pendentes que o extrato mais recente já não mostra foram anulados ou mudaram de valor.
    for (const m of [...livres.values()]) {
      if (!m.pendente || !noPeriodo(m)) continue
      estado.delete(m.id)
      livres.delete(m.id)
      if (!acrescentados.has(m.id)) plano.removidos.push(m)
    }

    const categoriaSoma = ultimaSoma?.categoria ?? daConta.find((m) => m.descricaoOriginal && /^Para EUR Poupan/i.test(m.descricaoOriginal))?.categoria ?? null
    for (const linha of novas) {
      const base = { conta, valor: linha.valor, descricao: '', descricaoOriginal: linha.original }
      const categoria = linha.arredondamento ? categoriaSoma : classificar(base, app.regras)
      const novo: Movimento = {
        ...base,
        id: crypto.randomUUID(),
        data: linha.data,
        descricao: linha.arredondamento ? 'Para a poupança Revolut' : lerTexto(linha.original).titulo,
        categoria,
        tipoManual: null,
        nota: '',
        classificadoPor: categoria === null ? null : 'regra',
        pendente: linha.pendente,
        ordem: ++ordem,
        importacaoId,
      }
      estado.set(novo.id, novo)
      acrescentados.add(novo.id)
      emparelhados.add(novo.id)
    }

    if (ultimaNaApp && extrato.inicio > ultimaNaApp && emparelhados.size === novas.length) {
      const antes = saldoApp(conta, somarDias(extrato.inicio, -1))
      const emFalta = antes === null ? null : extrato.saldoInicial - antes
      if (emFalta !== 0) {
        plano.avisos.push(
          `${conta}: há um intervalo sem dados entre ${dia(ultimaNaApp)} e ${dia(extrato.inicio)}` +
          `${emFalta === null ? '' : `, em que o saldo mudou ${(emFalta / 100).toFixed(2).replace('.', ',')} €`}. Importa também o extrato desse período.`)
      }
    }
    pares.push({ extrato, conta, emparelhados })
  })

  plano.novos = [...acrescentados].flatMap((id) => estado.get(id) ?? [])

  for (const { extrato, conta, emparelhados } of pares) {
    const daConta = [...estado.values()].filter((m) => m.conta === conta)
    // O primeiro dia do extrato do BPI pode vir cortado a meio.
    const cortado = extrato.origem === 'bpi' ? extrato.inicio : ''
    const sobra = daConta.filter((m) => m.data >= extrato.inicio && m.data !== cortado && m.data <= extrato.fim && !emparelhados.has(m.id) && !eSoma(m)
      && !(m.importacaoId === importacaoId && m.descricaoOriginal !== null && /^Para EUR Poupan/i.test(m.descricaoOriginal)))
    // O último dia de um extrato pode estar a meio: se a app já tem mais dias, compara-se na véspera.
    const haMais = daConta.some((m) => m.data > extrato.fim) || pares.some((p) => p.conta === conta && p.extrato.fim > extrato.fim)
    const data = haMais ? somarDias(extrato.fim, -1) : extrato.fim
    plano.reconciliacoes.push({
      ficheiro: extrato.ficheiro, conta, data, extrato: saldoNoDia(extrato, data), app: saldoApp(conta, data),
      semPar: sobra.filter((m) => m.data <= data),
    })
    for (let d = extrato.inicio; d <= extrato.fim; d = somarDias(d, 1)) {
      const saldo = saldoNoDia(extrato, d)
      const igual = plano.controlos.find((c) => c.conta === conta && c.data === d)
      if (igual) igual.saldo = saldo
      else plano.controlos.push({ importacaoId, conta, data: d, saldo })
    }
    if (extrato.poupanca) {
      const nome = app.poupancas.find((p) => /revolut/i.test(p.conta))?.conta ?? 'Poupança Revolut'
      const { data: quando, saldo } = extrato.poupanca
      const atual = plano.poupancas.find((p) => p.conta === nome) ?? app.poupancas.filter((p) => p.conta === nome).sort((a, b) => ((a.data ?? '') < (b.data ?? '') ? -1 : 1)).at(-1)
      if (!atual?.data || quando > atual.data || (quando === atual.data && saldo !== atual.saldo)) {
        plano.poupancas = [...plano.poupancas.filter((p) => p.conta !== nome), { conta: nome, data: quando, saldo, importacaoId }]
      }
    }
  }
  return plano
}

/** Saldos de controlo por ciclo: os do Excel, completados com os dos extratos mais recentes. */
export function saldosDeControlo(
  ciclos: readonly { etiqueta: string; inicio: DataISO; fim: DataISO | null }[],
  saldos: readonly SaldoCiclo[],
  controlos: readonly Controlo[],
  /** Da mais antiga para a mais recente. */
  importacoes: readonly { id: string }[],
  /** Último dia que o Excel conhecia de cada conta. */
  ultimoDiaExcel: ReadonlyMap<string, DataISO>,
): SaldoCiclo[] {
  const recente = new Map(importacoes.map((i, n) => [i.id, n]))
  const resultado: SaldoCiclo[] = []
  for (const conta of new Set(saldos.map((s) => s.conta))) {
    const doDia = new Map<DataISO, Controlo>()
    for (const c of controlos) {
      const outro = doDia.get(c.data)
      if (c.conta === conta && (!outro || recente.get(c.importacaoId)! >= recente.get(outro.importacaoId)!)) doDia.set(c.data, c)
    }
    const datas = [...doDia.keys()].sort()
    const ultimoExcel = ciclos.flatMap((c) => saldos.find((s) => s.conta === conta && s.ciclo === c.etiqueta) ?? []).at(-1)
    let anterior: Centimos | null = saldos.find((s) => s.conta === conta)!.inicial
    for (const c of ciclos) {
      const excel = saldos.find((s) => s.conta === conta && s.ciclo === c.etiqueta)
      const ate = c.fim ?? datas.at(-1)
      const extrato = ate !== undefined && ate >= c.inicio ? doDia.get(ate) : undefined
      // O último saldo do Excel foi tirado a meio do ciclo: só vale até esse dia.
      const aMeio = excel !== undefined && excel === ultimoExcel
      const final: Centimos | undefined = extrato?.saldo ?? (excel && (c.fim === null || !aMeio) ? excel.final : undefined)
      const limite = c.fim !== null ? undefined : extrato ? ate : ultimoDiaExcel.get(conta)
      if (anterior !== null && final !== undefined) resultado.push({ conta, ciclo: c.etiqueta, inicial: anterior, final, ...(limite ? { ate: limite } : {}) })
      anterior = final ?? null
    }
  }
  return resultado
}

/** Movimentos por classificar que as regras aprovadas já sabem resolver. */
export function classificarPendentes(movimentos: readonly Movimento[], regras: readonly Regra[]): { id: string; categoria: string }[] {
  return movimentos.flatMap((m) => {
    if (m.categoria !== null || m.tipoManual || !textoParaProcurar(m)) return []
    const categoria = classificar(m, regras)
    return categoria === null ? [] : [{ id: m.id, categoria }]
  })
}
