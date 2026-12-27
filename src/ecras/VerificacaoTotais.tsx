import { emCurso } from '../calculo/ciclos.ts'
import { formatarPercentagem, formatarValor } from '../calculo/dinheiro.ts'
import type { Verificacao, VerificacaoCiclo } from '../importacao/verificacao.ts'

export function VerificacaoTotais({ verificacao: v }: { verificacao: Verificacao }) {
  const comparados = v.ciclos.reduce((s, c) => s + c.comparados, 0)
  return (
    <section>
      <h2>Verificação dos totais</h2>
      {v.tudoCerto ? (
        <p className="certo">✓ Os saldos das contas batem certo em todos os ciclos.{comparados > 0 && ` ${comparados} totais iguais aos do Excel.`}</p>
      ) : (
        <p className="aviso">Há diferenças. Estão assinaladas nos ciclos abaixo.</p>
      )}
      {v.foraDeCiclo > 0 && <p className="aviso">{v.foraDeCiclo} movimentos têm data fora de todos os ciclos e não entram nos totais.</p>}
      <div className="cartoes">{v.ciclos.map((c) => <CartaoCiclo key={c.ciclo.etiqueta} c={c} />)}</div>
    </section>
  )
}

function CartaoCiclo({ c }: { c: VerificacaoCiclo }) {
  const r = c.resumo
  const linhas: [string, number, string?][] = [
    ['Receitas', r.receitas],
    ['Despesas correntes', r.despesasCorrentes],
    ['Sobra', r.sobra, 'sobra'],
    ['Projeto casa', r.projetoCasa],
    ['Investimento', r.investimento],
    ['Resultado de caixa', r.resultadoCaixa],
  ]
  return (
    <article className="cartao">
      <h3>{c.ciclo.etiqueta} {emCurso(c.ciclo) && <span>(em curso, valores parciais)</span>}</h3>
      <dl>
        {linhas.map(([nome, valor, classe]) => (
          <div key={nome}><dt className={classe}>{nome}</dt><dd>{formatarValor(valor)}</dd></div>
        ))}
        <div><dt>Taxa de poupança</dt><dd>{formatarPercentagem(r.taxaPoupanca)}</dd></div>
        {c.saldos.map((s) => (
          <div key={s.conta} className={s.diferenca === 0 ? '' : 'aviso'}>
            <dt>Saldo {s.conta}</dt>
            <dd>{s.diferenca === 0 ? '✓ certo' : `diferença ${formatarValor(s.diferenca)}`}</dd>
          </div>
        ))}
      </dl>
      {c.diferencas?.map((d) => (
        <p className="aviso" key={d.rotulo}>{d.rotulo}: {formatarValor(d.app)} na app, {formatarValor(d.excel)} no Excel</p>
      ))}
      <details>
        <summary>Ver {c.porCategoria.length} categorias</summary>
        <dl>
          {c.porCategoria.map(({ categoria, valor, movimentos }) => (
            <div key={categoria.nome}>
              <dt>{categoria.nome}<small>{categoria.tipo} · {movimentos} mov.</small></dt>
              <dd>{formatarValor(valor)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </article>
  )
}
