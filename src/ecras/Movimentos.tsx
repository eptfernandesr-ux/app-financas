import { useMemo, useRef, useState } from 'react'
import type { Dados } from '../armazenamento/useDados.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import { filtrar } from '../calculo/filtros.ts'
import { Acrescentar } from './Acrescentar.tsx'
import { ListaMovimentos } from './ListaMovimentos.tsx'

const POR_CLASSIFICAR = '\u0000'

export function Movimentos({ dados, soPorClassificar }: { dados: Dados; soPorClassificar: boolean }) {
  const [texto, setTexto] = useState('')
  const [ciclo, setCiclo] = useState('')
  const [conta, setConta] = useState('')
  const [categoria, setCategoria] = useState(soPorClassificar ? POR_CLASSIFICAR : '')
  const contas = useMemo(() => [...new Set(dados.movimentos.map((m) => m.conta))].sort(), [dados.movimentos])
  const lista = useMemo(
    () => filtrar(dados.movimentos, {
      texto,
      ciclo: dados.ciclos.find((c) => c.etiqueta === ciclo) ?? null,
      conta,
      categoria: categoria === POR_CLASSIFICAR ? null : categoria,
    }),
    [dados, texto, ciclo, conta, categoria],
  )
  const porClassificar = dados.movimentos.filter((m) => m.categoria === null).length
  const contagem = useRef<HTMLParagraphElement>(null)
  // O botão desaparece ao limpar: o foco passa para a contagem, que diz o resultado.
  const limpar = () => { setTexto(''); setCiclo(''); setConta(''); setCategoria(''); contagem.current?.focus() }

  const [aAcrescentar, setAAcrescentar] = useState(false)

  return (
    <>
      <div className="titulo">
        <h1>Movimentos</h1>
        <button type="button" className="botao" onClick={() => setAAcrescentar(true)}>Acrescentar</button>
      </div>
      {aAcrescentar && <Acrescentar dados={dados} contas={contas} fechar={() => setAAcrescentar(false)} />}
      <div className="campos">
        <label className="largo">
          <span>Procurar</span>
          <input type="search" value={texto} placeholder="Nome, nota ou valor" onChange={(e) => setTexto(e.target.value)} />
        </label>
        <label>
          <span>Ciclo</span>
          <select value={ciclo} onChange={(e) => setCiclo(e.target.value)}>
            <option value="">Todos</option>
            {[...dados.ciclos].reverse().map((c) => <option key={c.etiqueta}>{c.etiqueta}</option>)}
          </select>
        </label>
        <label>
          <span>Conta</span>
          <select value={conta} onChange={(e) => setConta(e.target.value)}>
            <option value="">Todas</option>
            {contas.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label className="largo">
          <span>Categoria</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Todas</option>
            <option value={POR_CLASSIFICAR}>Por classificar ({porClassificar})</option>
            {dados.categorias.map((c) => c.nome).sort((a, b) => a.localeCompare(b, 'pt')).map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <p ref={contagem} tabIndex={-1} className="legenda contagem" role="status">
        {lista.length === 1 ? '1 movimento' : `${lista.length} movimentos`} · entradas menos saídas: {formatarValor(lista.reduce((s, m) => s + m.valor, 0))}
        {(texto || ciclo || conta || categoria) && <button type="button" className="simples" onClick={limpar}>Limpar filtros</button>}
      </p>
      <ListaMovimentos key={`${texto}|${ciclo}|${conta}|${categoria}`} dados={dados} movimentos={lista} />
    </>
  )
}
