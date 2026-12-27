import { useState } from 'react'
import type { Movimento } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { comSinal, dataCurta } from './comum.tsx'
import { EditarMovimento } from './EditarMovimento.tsx'

const PAGINA = 100

export function ListaMovimentos({ dados, movimentos }: { dados: Dados; movimentos: Movimento[] }) {
  const [limite, setLimite] = useState(PAGINA)
  const [aEditar, setAEditar] = useState<Movimento | null>(null)
  const dias = new Map<string, Movimento[]>()
  for (const m of movimentos.slice(0, limite)) {
    if (!dias.has(m.data)) dias.set(m.data, [])
    dias.get(m.data)!.push(m)
  }
  return (
    <>
      {movimentos.length === 0 && <p>Nenhum movimento encontrado.</p>}
      {[...dias].map(([dia, lista]) => (
        <section key={dia} className="dia">
          <h3>{dataCurta(dia)}</h3>
          <ul className="lista cartao">
            {lista.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => setAEditar(m)}>
                  <span className="linha"><span>{m.descricao}</span><b>{comSinal(m.valor)}</b></span>
                  <small>
                    {m.categoria ?? <em className="alerta">? Por classificar</em>}
                    {m.tipoManual && ` · conta como ${m.tipoManual}`} · {m.conta}{m.pendente && ' · pendente'}{m.nota && ` · ${m.nota}`}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {movimentos.length > limite && (
        <button type="button" className="botao secundario" onClick={() => setLimite(limite + PAGINA)}>Mostrar mais ({movimentos.length - limite})</button>
      )}
      {aEditar && <EditarMovimento key={aEditar.id} movimento={aEditar} dados={dados} fechar={() => setAEditar(null)} />}
    </>
  )
}
