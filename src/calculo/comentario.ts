import { formatarPercentagem, formatarValor } from './dinheiro.ts'
import type { Painel } from './painel.ts'
import type { Metas } from './tipos.ts'

const pct = (f: number) => formatarPercentagem(f).replace(',0%', '%')

/** Comentário curto, só com regras sobre os números já calculados. */
export function comentar(p: Painel, metas: Metas): string[] {
  const frases: string[] = []
  const r = p.resumo
  if (p.periodo.ciclos.length === 0) return frases
  if (p.periodo.temCicloEmCurso) frases.push('O período inclui o ciclo em curso, por isso estes valores ainda vão mudar.')

  if (r.taxaPoupanca === null) {
    frases.push(`Em ${p.rotulo} não há receitas registadas. As despesas correntes somam ${formatarValor(r.despesasCorrentes)}.`)
  } else if (r.sobra < 0) {
    frases.push(`Em ${p.rotulo} as despesas correntes passaram as receitas em ${formatarValor(-r.sobra)}.`)
  } else {
    const face = r.taxaPoupanca >= metas.taxaPoupanca ? 'dentro da meta' : 'abaixo da meta'
    frases.push(`Em ${p.rotulo} sobraram ${formatarValor(r.sobra)}, ${formatarPercentagem(r.taxaPoupanca)} das receitas, ${face} de ${pct(metas.taxaPoupanca)}.`)
  }

  if (r.receitas > 0) {
    const acima = [
      ['As necessidades', r.necessidades / r.receitas, metas.necessidades] as const,
      ['As despesas de escolha', r.discricionarias / r.receitas, metas.despesas] as const,
    ].filter(([, f, meta]) => f > meta)
    for (const [nome, f, meta] of acima) frases.push(`${nome} levaram ${formatarPercentagem(f)} das receitas, acima do limite de ${pct(meta)}.`)
  }

  if (p.resumoAnterior) {
    const dif = r.despesasCorrentes - p.resumoAnterior.despesasCorrentes
    // Com um ciclo a meio, gastar menos do que no anterior ainda não quer dizer nada.
    if (dif > 0 || (dif < 0 && !p.periodo.temCicloEmCurso)) {
      frases.push(`Face a ${p.rotuloAnterior}, gastaste ${dif > 0 ? 'mais' : 'menos'} ${formatarValor(Math.abs(dif))} em despesas correntes.`)
    }
    const maior = [...p.variacoes].sort((a, b) => b.diferenca - a.diferenca)[0]
    if (maior && maior.estado === 'alerta') frases.push(`O que mais subiu foi ${maior.categoria}: mais ${formatarValor(maior.diferenca)}.`)
    const menor = [...p.variacoes].sort((a, b) => a.diferenca - b.diferenca)[0]
    if (menor && menor.diferenca <= -metas.alertaMinimo && !p.periodo.temCicloEmCurso) {
      frases.push(`O que mais desceu foi ${menor.categoria}: menos ${formatarValor(-menor.diferenca)}.`)
    }
  }
  if (r.projetoCasa !== 0) frases.push(`O projeto casa custou ${formatarValor(r.projetoCasa)}, fora das despesas correntes.`)
  if (r.numeroPorClassificar > 0) {
    const n = r.numeroPorClassificar
    frases.push(`${n === 1 ? 'Falta classificar 1 movimento' : `Faltam classificar ${n} movimentos`}, que ainda não ${n === 1 ? 'entra' : 'entram'} nestas contas.`)
  }
  return frases
}
