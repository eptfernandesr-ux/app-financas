import { useEffect, useRef, useState } from 'react'
import { acrescentarMovimentos } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { dataValida } from '../calculo/datas.ts'
import { lerValor } from '../calculo/dinheiro.ts'
import type { Centimos, DataISO } from '../calculo/tipos.ts'
import { lerColado } from '../importacao/extratos.ts'
import { classificar } from '../importacao/regras.ts'
import { comSinal, dataCurta, OpcoesCategoria } from './comum.tsx'

interface Linha {
  data: DataISO
  descricao: string
  valor: Centimos
  categoria: string
  daRegra: boolean
  repetido: boolean
  incluir: boolean
}

function hoje(): DataISO {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function Acrescentar({ dados, contas, fechar }: { dados: Dados; contas: string[]; fechar: () => void }) {
  const janela = useRef<HTMLDialogElement>(null)
  useEffect(() => janela.current?.showModal(), [])
  const [colar, setColar] = useState(false)
  const [conta, setConta] = useState(contas.find((c) => /revolut/i.test(c)) ?? contas[0] ?? '')
  const [erro, setErro] = useState('')
  // Um só
  const [data, setData] = useState(hoje)
  const [descricao, setDescricao] = useState('')
  const [valor, setValor] = useState('')
  const [entrada, setEntrada] = useState(false)
  const [categoria, setCategoria] = useState('')
  const [nota, setNota] = useState('')
  // Vários
  const [texto, setTexto] = useState('')
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [falhadas, setFalhadas] = useState<string[]>([])

  const jaExiste = (d: DataISO, v: Centimos) => dados.movimentos.filter((m) => m.conta === conta && m.data === d && m.valor === v).length
  const regra = (d: string, v: Centimos) => classificar({ conta, valor: v, descricao: d, descricaoOriginal: null }, dados.regras) ?? ''

  const gravar = (lista: Parameters<typeof acrescentarMovimentos>[0]) =>
    acrescentarMovimentos(lista).then(fechar, (e: unknown) => setErro(e instanceof Error ? e.message : 'Não consegui guardar.'))

  function guardarUm() {
    const v = lerValor(valor)
    if (!dataValida(data)) return setErro('Escolhe a data.')
    if (!descricao.trim()) return setErro('Escreve a descrição.')
    if (!v) return setErro('Escreve o valor, por exemplo 23,40.')
    const certo = entrada ? Math.abs(v) : -Math.abs(v)
    const daRegra = categoria ? '' : regra(descricao, certo)
    void gravar([{
      data, conta, descricao: descricao.trim(), valor: certo, nota: nota.trim(),
      categoria: categoria || daRegra || null, classificadoPor: categoria ? 'manual' : daRegra ? 'regra' : null,
    }])
  }
  function rever() {
    const lidas = lerColado(texto, hoje())
    const vistos = new Map<string, number>()
    setErro(lidas.length ? '' : 'Cola pelo menos uma linha.')
    setFalhadas(lidas.filter((l) => !l.movimento).map((l) => l.texto))
    setLinhas(lidas.length === 0 ? null : lidas.flatMap(({ movimento: m }) => {
      if (!m) return []
      const chave = `${m.data}|${m.valor}`
      vistos.set(chave, (vistos.get(chave) ?? 0) + 1)
      const repetido = vistos.get(chave)! <= jaExiste(m.data, m.valor)
      const c = regra(m.descricao, m.valor)
      return [{ ...m, categoria: c, daRegra: c !== '', repetido, incluir: !repetido }]
    }))
  }
  const mudar = (i: number, parte: Partial<Linha>) => setLinhas(linhas!.map((l, j) => (j === i ? { ...l, ...parte } : l)))
  const escolhidas = linhas?.filter((l) => l.incluir) ?? []

  const campoConta = (
    <label className="largo">
      <span>Conta</span>
      <select value={conta} onChange={(e) => setConta(e.target.value)}>{contas.map((c) => <option key={c}>{c}</option>)}</select>
    </label>
  )
  const vAtual = lerValor(valor)
  const parecido = !colar && vAtual ? jaExiste(data, entrada ? Math.abs(vAtual) : -Math.abs(vAtual)) > 0 : false

  return (
    <dialog ref={janela} aria-labelledby="titulo-acrescentar" onClose={fechar}>
      <h2 id="titulo-acrescentar">Acrescentar</h2>
      {!linhas && (
        <div className="filtros" role="group" aria-label="Quantos">
          <button type="button" aria-pressed={!colar} onClick={() => { setColar(false); setErro('') }}>Um movimento</button>
          <button type="button" aria-pressed={colar} onClick={() => { setColar(true); setErro('') }}>Colar várias linhas</button>
        </div>
      )}
      {erro && <p className="aviso" role="alert">{erro}</p>}

      {!colar && (
        <form onSubmit={(e) => { e.preventDefault(); guardarUm() }}>
          <div className="filtros" role="group" aria-label="Sentido">
            <button type="button" aria-pressed={!entrada} onClick={() => setEntrada(false)}>− Saída</button>
            <button type="button" aria-pressed={entrada} onClick={() => setEntrada(true)}>+ Entrada</button>
          </div>
          <div className="campos">
            <label><span>Data</span><input type="date" value={data} max="2099-12-31" onChange={(e) => setData(e.target.value)} /></label>
            <label><span>Valor (€)</span><input type="text" inputMode="decimal" placeholder="23,40" value={valor} onChange={(e) => setValor(e.target.value)} /></label>
            <label className="largo"><span>Descrição</span><input type="text" value={descricao} onChange={(e) => setDescricao(e.target.value)} /></label>
            {campoConta}
            <label className="largo">
              <span>Categoria</span>
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                <option value="">Usar as regras ou deixar por classificar</option>
                <OpcoesCategoria categorias={dados.categorias} />
              </select>
            </label>
            <label className="largo"><span>Nota</span><input type="text" value={nota} onChange={(e) => setNota(e.target.value)} /></label>
          </div>
          {parecido && <p className="aviso">Já há um movimento com esta data, conta e valor. Confirma que não é o mesmo.</p>}
          <div className="acoes">
            <button type="submit" className="botao">Guardar</button>
            <button type="button" className="botao secundario" onClick={fechar}>Cancelar</button>
          </div>
        </form>
      )}

      {colar && !linhas && (
        <form onSubmit={(e) => { e.preventDefault(); rever() }}>
          <div className="campos">
            {campoConta}
            <label className="largo">
              <span>Uma linha por movimento: data, descrição e valor</span>
              <textarea rows={6} value={texto} placeholder={'12/12 Loja 23,40\n13/12 Devolução +10,00'} onChange={(e) => setTexto(e.target.value)} />
            </label>
          </div>
          <p className="legenda">Sem sinal é uma saída. Para uma entrada, põe + antes do valor.</p>
          <div className="acoes">
            <button type="submit" className="botao">Rever</button>
            <button type="button" className="botao secundario" onClick={fechar}>Cancelar</button>
          </div>
        </form>
      )}

      {colar && linhas && (
        <>
          {falhadas.length > 0 && (
            <div className="aviso"><p>Não percebi estas linhas e não vão entrar:</p><ul>{falhadas.map((f, i) => <li key={i}>{f}</li>)}</ul></div>
          )}
          <ul className="regras">
            {linhas.map((l, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={l.incluir} onChange={() => mudar(i, { incluir: !l.incluir })} />
                  <span><strong>{l.descricao}</strong> {comSinal(l.valor)}<small>{dataCurta(l.data)} · {conta}{l.repetido && ' · parece já estar na app'}</small></span>
                </label>
                <select aria-label={`Categoria de ${l.descricao}`} value={l.categoria} onChange={(e) => mudar(i, { categoria: e.target.value, daRegra: false })}>
                  <option value="">Por classificar</option>
                  <OpcoesCategoria categorias={dados.categorias} />
                </select>
              </li>
            ))}
          </ul>
          <div className="acoes">
            <button type="button" className="botao" disabled={escolhidas.length === 0}
              onClick={() => gravar(escolhidas.map((l) => ({
                data: l.data, conta, descricao: l.descricao, valor: l.valor, nota: '',
                categoria: l.categoria || null, classificadoPor: l.categoria ? (l.daRegra ? 'regra' : 'manual') : null,
              })))}>
              Gravar {escolhidas.length}
            </button>
            <button type="button" className="botao secundario" onClick={() => setLinhas(null)}>Voltar</button>
          </div>
        </>
      )}
    </dialog>
  )
}
