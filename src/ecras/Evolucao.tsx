import { useState } from 'react'
import { emCurso } from '../calculo/ciclos.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import type { LinhaCiclo } from '../calculo/painel.ts'

const ALTURA = 150

/** Se as colunas não couberem, mostra primeiro as mais recentes. */
const mostrarFim = (e: HTMLElement | null) => { if (e) e.scrollLeft = e.scrollWidth }

/** Receitas ao lado das despesas (necessidades + despesas) e, por baixo, a sobra na mesma escala. */
export function Evolucao({ linhas, atual }: { linhas: LinhaCiclo[]; atual: string | undefined }) {
  const [escolhida, setEscolhida] = useState<string | null>(null)
  const sel = linhas.find((l) => l.ciclo.etiqueta === (escolhida ?? atual)) ?? linhas.at(-1)
  if (!sel) return null
  const maximo = Math.max(1, ...linhas.flatMap((l) => [l.resumo.receitas, l.resumo.despesasCorrentes, Math.abs(l.resumo.sobra)]))
  const px = (v: number) => (Math.max(0, v) / maximo) * ALTURA
  const acima = Math.max(...linhas.map((l) => px(l.resumo.sobra)))
  const abaixo = Math.max(...linhas.map((l) => px(-l.resumo.sobra)))
  const valores = (l: LinhaCiclo) =>
    [['Receitas', l.resumo.receitas], ['Necessidades', l.resumo.necessidades], ['Despesas', l.resumo.discricionarias], ['Sobra', l.resumo.sobra]] as const

  return (
    <section className="cartao evolucao">
      <h2>Evolução por ciclo</h2>
      <div className="leitura">
        <b>{sel.ciclo.etiqueta}{emCurso(sel.ciclo) && ' (em curso)'}</b>
        <dl>
          {valores(sel).map(([nome, v]) => (
            <div key={nome}><dt><i className={`chave ${nome.toLowerCase()}`} />{nome}</dt><dd>{formatarValor(v)}</dd></div>
          ))}
        </dl>
      </div>
      <div className="colunas" ref={mostrarFim}>
        {linhas.map((l) => {
          const r = l.resumo
          return (
            <button
              key={l.ciclo.etiqueta}
              type="button"
              aria-pressed={l === sel}
              aria-label={`${l.ciclo.etiqueta}: ${valores(l).map(([n, v]) => `${n} ${formatarValor(v)}`).join(', ')}`}
              onClick={() => setEscolhida(l.ciclo.etiqueta)}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') setEscolhida(l.ciclo.etiqueta) }}
              onFocus={() => setEscolhida(l.ciclo.etiqueta)}
            >
              <span className="par" style={{ height: ALTURA }}>
                <span className="receitas" style={{ height: px(r.receitas) }} />
                <span className="pilha">
                  <span className="despesas" style={{ height: px(r.discricionarias) }} />
                  <span className="necessidades" style={{ height: px(r.necessidades) }} />
                </span>
              </span>
              <span className="etiqueta">{l.ciclo.etiqueta.replace('-', ' ')}</span>
              <span className="saldo" style={{ height: acima + abaixo + 2 }}>
                <span className={r.sobra < 0 ? 'negativa' : 'positiva'} style={r.sobra < 0 ? { top: acima, height: px(-r.sobra) } : { bottom: abaixo + 2, height: px(r.sobra) }} />
                <i style={{ top: acima }} />
              </span>
            </button>
          )
        })}
      </div>
      <p className="legenda">Em cima, receitas e despesas correntes. Em baixo, a sobra: para cima é positiva, para baixo é negativa.</p>
      <details>
        <summary>Ver em tabela</summary>
        <div className="rolar">
          <table>
            <thead><tr><th scope="col">Ciclo</th><th scope="col">Receitas</th><th scope="col">Desp. correntes</th><th scope="col">Sobra</th></tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.ciclo.etiqueta}>
                  <th scope="row">{l.ciclo.etiqueta}{emCurso(l.ciclo) && <small>em curso</small>}</th>
                  <td>{formatarValor(l.resumo.receitas)}</td><td>{formatarValor(l.resumo.despesasCorrentes)}</td><td>{formatarValor(l.resumo.sobra)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}
