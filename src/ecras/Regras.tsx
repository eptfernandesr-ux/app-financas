import { useMemo, useState } from 'react'
import { apagarRegra, guardarRegras } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import { proporRegras, type Proposta, type Regra } from '../importacao/regras.ts'

export function Regras({ dados }: { dados: Dados }) {
  const { movimentos, categorias, regras, regrasRevistas } = dados
  const { propostas, ambiguas, outras } = useMemo(() => {
    const guardadas = new Map(regras.map((r) => [r.id, r]))
    const p = proporRegras(movimentos, categorias)
    // Uma regra em vigor com outra categoria ganha à proposta: foi uma decisão tua.
    const semConflito = p.propostas.filter((x) => (guardadas.get(x.id)?.categoria ?? x.categoria) === x.categoria)
    const ids = new Set(semConflito.map((x) => x.id))
    return { propostas: semConflito, ambiguas: p.ambiguas, outras: regras.filter((r) => !ids.has(r.id)) }
  }, [movimentos, categorias, regras])

  // Só o que mudaste e ainda não guardaste; o resto vem sempre da base de dados.
  const [mudancas, setMudancas] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [erro, setErro] = useState(false)
  const emVigor = new Set(regras.map((r) => r.id))
  const escolhida = (p: Proposta) => mudancas.get(p.id) ?? (emVigor.has(p.id) || (!regrasRevistas && !p.duvida))
  const aprovadas = propostas.filter(escolhida)
  const porGuardar = !regrasRevistas || mudancas.size > 0

  const guardar = () => {
    const limpas = aprovadas.map(({ vezes: _v, duvida: _d, ...regra }): Regra => regra)
    guardarRegras(limpas, propostas.map((p) => p.id)).then(
      () => { setMudancas(new Map()); setErro(false) },
      () => setErro(true),
    )
  }

  const lista = (itens: Proposta[]) => (
    <ul className="regras">
      {itens.map((p) => (
        <li key={p.id}>
          <label>
            <input type="checkbox" checked={escolhida(p)} onChange={() => setMudancas(new Map(mudancas).set(p.id, !escolhida(p)))} />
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
  const seguras = propostas.filter((p) => !p.duvida)
  const duvidosas = propostas.filter((p) => p.duvida)
  return (
    <section className="cartao">
      <p>Tiradas do teu histórico. As que ficarem com visto serão usadas nos próximos extratos. O resto fica "Por classificar" e a app pergunta-te.</p>
      {outras.length > 0 && (
        <details>
          <summary>Criadas nas tuas correções ({outras.length})</summary>
          <ul className="regras">
            {outras.map((r) => (
              <li key={r.id} className="com-botao">
                <span><strong>{r.texto}</strong> → {r.categoria}</span>
                <button type="button" className="botao secundario" aria-label={`Apagar a regra ${r.texto}`} onClick={() => void apagarRegra(r.id)}>Apagar</button>
              </li>
            ))}
          </ul>
        </details>
      )}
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
        <button className="botao" disabled={!porGuardar} onClick={guardar}>Aprovar {aprovadas.length} regras</button>
        <span role="status">
          {erro ? 'Não consegui guardar. Tenta outra vez.' : !porGuardar ? '✓ Regras aprovadas' : mudancas.size > 0 && 'Alterações por guardar'}
        </span>
      </div>
    </section>
  )
}
