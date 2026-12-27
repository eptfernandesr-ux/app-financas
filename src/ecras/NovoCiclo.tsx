import { useMemo, useState } from 'react'
import { abrirNovoCiclo } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { abrirCiclo } from '../calculo/ciclos.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import { procurarOrdenado } from '../calculo/ordenado.ts'
import { dataCurta } from './comum.tsx'

let ignorado = ''

/** Propõe fechar o ciclo quando entra um ordenado. Só muda alguma coisa com a tua confirmação. */
export function NovoCiclo({ dados }: { dados: Dados }) {
  const [agoraNao, setAgoraNao] = useState(ignorado)
  const [erro, setErro] = useState('')
  const ordenado = useMemo(() => procurarOrdenado(dados.movimentos, dados.ciclos), [dados])
  if (!ordenado || ordenado.id === agoraNao) return null
  const [fechado, aberto] = abrirCiclo(dados.ciclos, ordenado.data).slice(-2)
  return (
    <section className="cartao aviso">
      <h2>Entrou um ordenado novo?</h2>
      <p>
        {ordenado.descricao}, {formatarValor(ordenado.valor)} a {dataCurta(ordenado.data)}. Se for o ordenado, fecho {fechado!.etiqueta} a {dataCurta(fechado!.fim!)} e abro {aberto!.etiqueta}.
      </p>
      {erro && <p role="alert">{erro}</p>}
      <div className="acoes">
        <button type="button" className="botao" onClick={() => abrirNovoCiclo(ordenado).catch((e: unknown) => setErro(e instanceof Error ? e.message : 'Não consegui abrir o ciclo.'))}>
          Fechar {fechado!.etiqueta} e abrir {aberto!.etiqueta}
        </button>
        <button type="button" className="botao secundario" onClick={() => { ignorado = ordenado.id; setAgoraNao(ordenado.id) }}>Agora não</button>
      </div>
    </section>
  )
}
