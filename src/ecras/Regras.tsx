import { useEffect, useMemo, useState } from 'react'
import { bd, guardarRegras, type Movimento } from '../armazenamento/bd.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import type { CategoriaExcel } from '../importacao/excel.ts'
import { proporRegras, type Proposta } from '../importacao/regras.ts'

export function Regras({ movimentos, categorias }: { movimentos: Movimento[]; categorias: CategoriaExcel[] }) {
  const { propostas, ambiguas } = useMemo(() => proporRegras(movimentos, categorias), [movimentos, categorias])
  const [escolhidas, setEscolhidas] = useState<Set<string> | null>(null)
  const [estado, setEstado] = useState<'por aprovar' | 'alterada' | 'guardada' | 'erro'>('por aprovar')

  useEffect(() => {
    let ativo = true
    void Promise.all([bd.definicoes.get('regrasRevistas'), bd.regras.toCollection().primaryKeys()]).then(([revistas, ids]) => {
      if (!ativo) return
      setEscolhidas(new Set(revistas ? ids : propostas.filter((p) => !p.duvida).map((p) => p.id)))
      setEstado(revistas ? 'guardada' : 'por aprovar')
    })
    return () => { ativo = false }
  }, [propostas])

  if (!escolhidas) return null
  const alternar = (id: string) => {
    const novas = new Set(escolhidas)
    if (!novas.delete(id)) novas.add(id)
    setEscolhidas(novas)
    setEstado('alterada')
  }
  const guardar = () =>
    guardarRegras(
      propostas.filter((p) => escolhidas.has(p.id)).map(({ vezes: _v, duvida: _d, ...regra }) => regra),
    ).then(() => setEstado('guardada'), () => setEstado('erro'))

  const seguras = propostas.filter((p) => !p.duvida)
  const duvidosas = propostas.filter((p) => p.duvida)
  const lista = (itens: Proposta[]) => (
    <ul className="regras">
      {itens.map((p) => (
        <li key={p.id}>
          <label>
            <input type="checkbox" checked={escolhidas.has(p.id)} onChange={() => alternar(p.id)} />
            <span>
              <strong>{p.texto}</strong> → {p.categoria}
              <small>
                {p.vezes === 1 ? '1 vez' : `${p.vezes} vezes`}
                {p.valorMin !== null && p.valorMax !== null && ` · só de ${formatarValor(p.valorMin)} a ${formatarValor(p.valorMax)}`}
                {p.duvida && ` · ${p.duvida}`}
              </small>
            </span>
          </label>
        </li>
      ))}
    </ul>
  )
  return (
    <section className="cartao">
      <h2>Regras de classificação</h2>
      <p>Tiradas do teu histórico. As que ficarem com visto serão usadas nos próximos extratos. O resto fica "Por classificar" e a app pergunta-te.</p>
      <details>
        <summary>Seguras ({seguras.length})</summary>
        {lista(seguras)}
      </details>
      <details>
        <summary>A confirmar por ti ({duvidosas.length})</summary>
        {lista(duvidosas)}
      </details>
      <details>
        <summary>Pergunta sempre ({ambiguas.length})</summary>
        <ul className="regras">
          {ambiguas.map((a) => (
            <li key={a.texto}>
              <strong>{a.texto}</strong>
              <small>{a.categorias.map((c) => `${c.categoria} (${c.vezes})`).join(' · ')}</small>
            </li>
          ))}
        </ul>
      </details>
      <div className="acoes">
        <button className="botao" disabled={estado === 'guardada'} onClick={guardar}>Aprovar {escolhidas.size} regras</button>
        <span role="status">
          {estado === 'guardada' && '✓ Regras aprovadas'}
          {estado === 'alterada' && 'Alterações por guardar'}
          {estado === 'erro' && 'Não consegui guardar. Tenta outra vez.'}
        </span>
      </div>
    </section>
  )
}
