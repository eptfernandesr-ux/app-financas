import { useState } from 'react'
import { emCurso } from '../calculo/ciclos.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import { mediaCategoria } from '../calculo/painel.ts'
import type { Categoria, Tipo } from '../calculo/tipos.ts'
import { Barra, blocoDoTipo, ligacaoCategoria, SeletorPeriodo, textoVariacao, type PropsConsulta } from './comum.tsx'
import { ListaMovimentos } from './ListaMovimentos.tsx'

// As transferências internas e os neutros não são gastos: vêem-se no separador Movimentos.
const FILTROS: [string, Tipo[]][] = [
  ['Tudo', ['Receita', 'Fixa', 'Essencial variável', 'Discricionária', 'Pontual (casa)', 'Poupança/Invest.']],
  ['Fixas', ['Fixa']],
  ['Essenciais', ['Essencial variável']],
  ['Despesas', ['Discricionária']],
  ['Casa e investimento', ['Pontual (casa)', 'Poupança/Invest.']],
]
let filtroEscolhido = 'Tudo'

export function Categorias(props: PropsConsulta & { aberta: string | undefined }) {
  const { dados, painel: p } = props
  const [filtro, setFiltro] = useState(filtroEscolhido)
  const aberta = dados.categorias.find((c) => c.nome === props.aberta)
  if (aberta) return <Detalhe {...props} categoria={aberta} />

  const tipos = FILTROS.find(([n]) => n === filtro)![1]
  const lista = dados.categorias
    .filter((c) => tipos.includes(c.tipo) && (p.totais.has(c.nome) || p.totaisAnteriores?.has(c.nome)))
    .map((c) => ({ ...c, valor: p.totais.get(c.nome) ?? 0 }))
    .sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome, 'pt'))
  return (
    <>
      <h1>Categorias</h1>
      <SeletorPeriodo {...props} />
      <div className="filtros" role="group" aria-label="Filtrar categorias">
        {FILTROS.map(([nome]) => (
          <button key={nome} type="button" aria-pressed={filtro === nome} onClick={() => { filtroEscolhido = nome; setFiltro(nome) }}>{nome}</button>
        ))}
      </div>
      {lista.length === 0 && <p>Sem movimentos destas categorias neste período.</p>}
      <div className="cartoes">
        {lista.map((c) => (
          <a key={c.nome} className={`cartao categoria ${blocoDoTipo(c.tipo)}`} href={ligacaoCategoria(c.nome)}>
            <h2>{c.nome}</h2>
            <strong>{formatarValor(c.valor)}</strong>
            <small>{c.tipo}{p.totaisAnteriores && ` · ${textoVariacao(c.valor, p.totaisAnteriores.get(c.nome) ?? 0)}`}</small>
          </a>
        ))}
      </div>
    </>
  )
}

function Detalhe(props: PropsConsulta & { categoria: Categoria }) {
  const { dados, painel: p, categoria: c } = props
  const media = mediaCategoria(p.porCiclo, c.nome)
  const linhas = p.porCiclo.map((l) => ({ ciclo: l.ciclo, valor: l.totais.get(c.nome) ?? 0 }))
  const maximo = Math.max(0, ...linhas.map((l) => Math.abs(l.valor)))
  const escolhidos = p.periodo.ciclos
  const movimentos = dados.movimentos.filter(
    (m) => m.categoria === c.nome && escolhidos.some((k) => m.data >= k.inicio && (k.fim === null || m.data <= k.fim)),
  )
  return (
    <>
      <a className="voltar" href="#/categorias">‹ Categorias</a>
      <h1>{c.nome}</h1>
      <p>{c.tipo}</p>
      <SeletorPeriodo {...props} />
      <section className="numeros">
        <div className="cartao">
          <h2>Total em {p.rotulo}</h2>
          <strong>{formatarValor(p.totais.get(c.nome) ?? 0)}</strong>
          {p.totaisAnteriores && <small>{textoVariacao(p.totais.get(c.nome) ?? 0, p.totaisAnteriores.get(c.nome) ?? 0)}</small>}
        </div>
        <div className="cartao">
          <h2>Média por ciclo</h2>
          <strong>{media === null ? '–' : formatarValor(media)}</strong>
          <small>todos os ciclos completos</small>
        </div>
      </section>
      <section className="cartao">
        <h2>Por ciclo</h2>
        <ul className="barras">
          {linhas.map((l) => (
            <li key={l.ciclo.etiqueta} className={escolhidos.includes(l.ciclo) ? 'escolhido' : ''}>
              <span>{l.ciclo.etiqueta}{emCurso(l.ciclo) && '*'}</span>
              <Barra valor={Math.abs(l.valor)} maximo={maximo} bloco={blocoDoTipo(c.tipo)} />
              <b>{formatarValor(l.valor)}</b>
            </li>
          ))}
        </ul>
        {linhas.some((l) => emCurso(l.ciclo)) && <p className="legenda">* em curso, valor parcial</p>}
      </section>
      <h2>Movimentos em {p.rotulo}</h2>
      <ListaMovimentos dados={dados} movimentos={movimentos} />
    </>
  )
}
