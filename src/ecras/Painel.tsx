import { useMemo } from 'react'
import { blocos503020, type Bloco, type Variacao } from '../calculo/analise.ts'
import { emCurso } from '../calculo/ciclos.ts'
import { comentar } from '../calculo/comentario.ts'
import { formatarPercentagem, formatarValor } from '../calculo/dinheiro.ts'
import { contasDaCasa } from '../calculo/painel.ts'
import { Barra, blocoDoTipo, comSinal, ligacaoCategoria, SeletorPeriodo, textoVariacao, type PropsConsulta } from './comum.tsx'
import { AvisoCopia } from './Copia.tsx'
import { Evolucao } from './Evolucao.tsx'

export function EcraPainel(props: PropsConsulta) {
  const { dados, painel: p } = props
  const { resumo: r, resumoAnterior: a } = p
  const blocos = blocos503020(r, dados.metas)
  const frases = useMemo(() => comentar(p, dados.metas), [p, dados.metas])
  const contas = contasDaCasa(p, dados.categorias)
  const porClassificar = dados.movimentos.filter((m) => m.categoria === null && !m.tipoManual).length
  const maximo = Math.max(0, ...p.top.map((t) => t.valor))
  const variacao = new Map(p.variacoes.map((v) => [v.categoria, v]))

  const numeros: [string, string, string | null][] = [
    ['Receitas', formatarValor(r.receitas), a && textoVariacao(r.receitas, a.receitas)],
    ['Despesas correntes', formatarValor(r.despesasCorrentes), a && textoVariacao(r.despesasCorrentes, a.despesasCorrentes)],
    ['Sobra', formatarValor(r.sobra), a && textoVariacao(r.sobra, a.sobra)],
    ['Taxa de poupança', formatarPercentagem(r.taxaPoupanca), a && r.taxaPoupanca !== null && a.taxaPoupanca !== null ? pontos(r.taxaPoupanca - a.taxaPoupanca) : null],
    ['Investimento', formatarValor(r.investimento), a && textoVariacao(r.investimento, a.investimento)],
  ]
  if (r.projetoCasa !== 0) numeros.push(['Projeto casa', formatarValor(r.projetoCasa), a && textoVariacao(r.projetoCasa, a.projetoCasa)])

  return (
    <>
      <h1>Painel</h1>
      <AvisoCopia dados={dados} />
      <SeletorPeriodo {...props} />
      {porClassificar > 0 && (
        <p className="aviso"><a href="#/movimentos/por-classificar">{porClassificar === 1 ? '1 movimento' : `${porClassificar} movimentos`} por classificar</a></p>
      )}

      {p.periodo.ciclos.length === 1 && p.periodo.ciclos[0]!.nota && <p className="nota">Nota: {p.periodo.ciclos[0]!.nota}</p>}

      <section className="numeros" aria-label="Resumo">
        {numeros.map(([nome, valor, dif]) => (
          <div className="cartao" key={nome}>
            <h2>{nome}</h2>
            <strong>{valor}</strong>
            {dif && <small>{dif}</small>}
          </div>
        ))}
      </section>

      <div className="grelha">
        <section className="cartao">
          <h2>Comentário</h2>
          <ul className="comentario">{frases.map((f) => <li key={f}>{f}</li>)}</ul>
        </section>

        <section className="cartao">
          <h2>50/30/20 <span>em % das receitas</span></h2>
          <LinhaBloco nome="Necessidades" bloco="necessidades" b={blocos.necessidades} maximo />
          <LinhaBloco nome="Despesas" bloco="despesas" b={blocos.despesas} maximo />
          <LinhaBloco nome="Sobra" bloco="poupanca" b={blocos.sobra} />
        </section>

        <section className="cartao">
          <h2>Alertas</h2>
          {!a ? <p>Sem período anterior para comparar.</p>
            : p.subidas.length === 0 ? <p>Nenhuma categoria subiu face a {p.rotuloAnterior}.</p>
              : <Subidas lista={p.subidas} />}
        </section>

        <section className="cartao">
          <h2>Top 10 categorias</h2>
          {p.top.length === 0 && <p>Sem despesas correntes neste período.</p>}
          <ul className="lista">
            {p.top.map((t) => {
              const v = variacao.get(t.categoria)
              return (
                <li key={t.categoria}>
                  <a href={ligacaoCategoria(t.categoria)}>
                    <span className="linha"><span>{t.categoria}</span><b>{formatarValor(t.valor)}</b></span>
                    <Barra valor={t.valor} maximo={maximo} bloco={blocoDoTipo(t.tipo)} />
                    <small>{t.tipo}{v && ` · ${v.novo ? 'novo' : textoVariacao(v.atual, v.anterior)}`}</small>
                  </a>
                </li>
              )
            })}
          </ul>
        </section>

        <Evolucao key={p.rotulo} linhas={p.porCiclo.slice(-12)} atual={p.periodo.ciclos.at(-1)?.etiqueta} />

        {contas.contas.length > 0 && (
          <section className="cartao">
            <h2>Contas da casa <span>por ciclo</span></h2>
            <div className="rolar">
              <table>
                <thead><tr><th scope="col">Ciclo</th>{contas.contas.map((c) => <th scope="col" key={c.nome}>{c.nome}</th>)}</tr></thead>
                <tbody>
                  {contas.ciclos.map((c, i) => (
                    <tr key={c.etiqueta}>
                      <th scope="row">{c.etiqueta}{emCurso(c) && <small>em curso</small>}</th>
                      {contas.contas.map((k) => <td key={k.nome}>{formatarValor(k.valores[i]!)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </>
  )
}

function pontos(dif: number): string {
  const t = formatarPercentagem(dif).replace('%', '')
  return t === '0,0' ? 'igual' : `${dif > 0 ? '+' : ''}${t} pontos`
}

function LinhaBloco({ nome, bloco, b, maximo = false }: { nome: string; bloco: string; b: Bloco; maximo?: boolean }) {
  const meta = `${maximo ? 'até' : 'pelo menos'} ${formatarPercentagem(b.meta).replace(',0%', '%')}`
  return (
    <div className="bloco">
      <span className="linha"><span>{nome}</span><b>{formatarPercentagem(b.fracao)}</b></span>
      <span className="medidor" aria-hidden="true">
        <span className={bloco} style={{ width: `${Math.max(0, Math.min(1, b.fracao ?? 0)) * 100}%` }} />
        <i style={{ left: `${Math.min(1, b.meta) * 100}%` }} />
      </span>
      <small>{formatarValor(b.valor)} · meta {meta}{b.cumpre !== null && (b.cumpre ? ' · ✓ cumprida' : ' · ✕ por cumprir')}</small>
    </div>
  )
}

function Subidas({ lista }: { lista: Variacao[] }) {
  const linha = (v: Variacao) => (
    <li key={v.categoria}>
      <a href={ligacaoCategoria(v.categoria)}>
        <span className="linha">
          <span><em className={v.estado}>{v.estado === 'alerta' ? '▲ Alerta' : '△ Subiu'}</em> {v.categoria}</span>
          <b>{comSinal(v.diferenca)}</b>
        </span>
        <small>{formatarValor(v.anterior)} → {formatarValor(v.atual)}{v.novo ? ' · novo' : v.percentagem !== null && ` · +${formatarPercentagem(v.percentagem)}`}</small>
      </a>
    </li>
  )
  const alertas = lista.filter((v) => v.estado === 'alerta')
  const pequenas = lista.filter((v) => v.estado !== 'alerta')
  return (
    <>
      {alertas.length > 0 ? <ul className="lista">{alertas.map(linha)}</ul> : <p>Nenhum alerta. Só houve subidas pequenas.</p>}
      {pequenas.length > 0 && (
        <details>
          <summary>Subidas pequenas ({pequenas.length})</summary>
          <ul className="lista">{pequenas.map(linha)}</ul>
        </details>
      )}
    </>
  )
}
