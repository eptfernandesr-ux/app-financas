import { useState } from 'react'
import {
  abrirNovoCiclo, acrescentarCategoria, anularCiclo, apagarCategoria, guardarMetas, guardarNotaCiclo, mudarTipoCategoria, podeAnularCiclo, renomearCategoria, type CicloGuardado,
} from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { emCurso } from '../calculo/ciclos.ts'
import { dataValida, etiquetaDoCiclo } from '../calculo/datas.ts'
import { lerPercentagem, lerValor, textoPercentagem, textoValor } from '../calculo/dinheiro.ts'
import { TIPOS, type Categoria, type Metas, type Tipo } from '../calculo/tipos.ts'
import { CampoTexto, dataCurta, hojeISO, JanelaFormulario, MensagemErro, mensagemErro, type Falha } from './comum.tsx'
import { focarAoAparecer } from './foco.ts'

// ---------- Metas ----------

const CAMPOS: { chave: keyof Metas; nome: string; modo: 'percentagem' | 'euros' | 'numero' }[] = [
  { chave: 'necessidades', nome: 'Necessidades, no máximo (%)', modo: 'percentagem' },
  { chave: 'despesas', nome: 'Despesas, no máximo (%)', modo: 'percentagem' },
  { chave: 'taxaPoupanca', nome: 'Sobra, no mínimo (%)', modo: 'percentagem' },
  { chave: 'alertaMinimo', nome: 'Alerta: subiu pelo menos (€)', modo: 'euros' },
  { chave: 'alertaPercentagem', nome: 'Alerta: e pelo menos (%)', modo: 'percentagem' },
  { chave: 'mesesFundoEmergencia', nome: 'Fundo de emergência (meses)', modo: 'numero' },
]
const paraTexto = (m: Metas) => Object.fromEntries(CAMPOS.map(({ chave, modo }) =>
  [chave, modo === 'percentagem' ? textoPercentagem(m[chave]) : modo === 'euros' ? textoValor(m[chave]) : textoPercentagem(m[chave] / 100)])) as Record<keyof Metas, string>

export function EditarMetas({ dados }: { dados: Dados }) {
  const [textos, setTextos] = useState(() => paraTexto(dados.metas))
  const [estado, setEstado] = useState<{ erro?: Falha; certo?: boolean }>({})
  function guardar() {
    const novas = { ...dados.metas }
    const atuais = paraTexto(dados.metas)
    for (const { chave, nome, modo } of CAMPOS) {
      if (textos[chave] === atuais[chave]) continue
      const p = modo === 'euros' ? lerValor(textos[chave]) : lerPercentagem(textos[chave])
      const v = p !== null && modo === 'numero' ? Math.round(p * 10000) / 100 : p
      if (v === null || v < 0 || (modo === 'percentagem' && v > 1 && chave !== 'alertaPercentagem') || (modo === 'numero' && v === 0)) {
        return setEstado({ erro: { campo: chave, texto: `Confirma o valor de "${nome}".` } })
      }
      novas[chave] = v
    }
    guardarMetas(novas).then(() => { setTextos(paraTexto(novas)); setEstado({ certo: true }) }, (e: unknown) => setEstado({ erro: { texto: mensagemErro(e) } }))
  }
  return (
    <section className="cartao">
      <form onSubmit={(e) => { e.preventDefault(); guardar() }}>
        <p>As percentagens de necessidades, despesas e sobra são sobre as receitas. O alerta só aparece se a categoria subir os dois valores.</p>
        <div className="campos metas">
          {CAMPOS.map(({ chave, nome }) => (
            <CampoTexto key={chave} campo={chave} nome={nome} valor={textos[chave]} mudar={(v) => { setTextos({ ...textos, [chave]: v }); setEstado({}) }} numero />
          ))}
        </div>
        <MensagemErro falha={estado.erro ?? null} />
        <div className="acoes"><button type="submit" className="botao">Guardar metas</button><span role="status">{estado.certo && '✓ Guardado'}</span></div>
      </form>
    </section>
  )
}

// ---------- Ciclos ----------

export function Ciclos({ dados }: { dados: Dados }) {
  const [aAbrir, setAAbrir] = useState(false)
  const [nota, setNota] = useState<CicloGuardado | null>(null)
  const [aAnular, setAAnular] = useState('')
  const [erro, setErro] = useState('')
  return (
    <section className="cartao">
      <p>Um ciclo começa no dia em que o ordenado entra. Na nota podes escrever, por exemplo, o saldo do cartão de alimentação: não entra nas contas.</p>
      {erro && <p className="aviso" role="alert">{erro}</p>}
      <ul className="regras">
        {[...dados.ciclos].reverse().map((c) => (
          <li key={c.etiqueta}>
            <strong>{c.etiqueta}</strong>
            <small>{dataCurta(c.inicio)} a {emCurso(c) ? 'hoje (em curso)' : dataCurta(c.fim!)}</small>
            {c.nota && <p className="nota">{c.nota}</p>}
            <div className="acoes juntas">
              <button type="button" className="botao secundario" aria-label={`${c.nota ? 'Mudar nota' : 'Escrever nota'} de ${c.etiqueta}`} onClick={() => setNota(c)}>{c.nota ? 'Mudar nota' : 'Escrever nota'}</button>
              {podeAnularCiclo(c.etiqueta, dados.ciclos, dados.saldos) && aAnular !== c.etiqueta && (
                <button type="button" className="botao secundario" onClick={() => setAAnular(c.etiqueta)}>Anular este ciclo</button>
              )}
            </div>
            {aAnular === c.etiqueta && (
              <div className="aviso" ref={focarAoAparecer}>
                <p>Os dias de {c.etiqueta} voltam ao ciclo anterior. Os movimentos não se perdem, mas a nota de {c.etiqueta} sim.</p>
                <div className="acoes">
                  <button type="button" className="botao perigo" onClick={() => anularCiclo(c.etiqueta).then(() => { setAAnular(''); setErro('') }, (e: unknown) => setErro(mensagemErro(e)))}>Anular</button>
                  <button type="button" className="botao secundario" onClick={() => setAAnular('')}>Manter</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="acoes"><button type="button" className="botao" onClick={() => setAAbrir(true)}>Abrir ciclo novo</button></div>
      {aAbrir && <AbrirCiclo dados={dados} fechar={() => setAAbrir(false)} />}
      {nota && <NotaCiclo c={nota} fechar={() => setNota(null)} />}
    </section>
  )
}

function AbrirCiclo({ dados, fechar }: { dados: Dados; fechar: () => void }) {
  const [data, setData] = useState('')
  const ultimo = dados.ciclos.at(-1)
  const valida = dataValida(data) && data <= hojeISO() && (!ultimo || data > ultimo.inicio)
  const guardar = () => (valida ? abrirNovoCiclo({ data }) : { campo: 'data', texto: `Escolhe o dia em que o ordenado entrou${ultimo ? `, depois de ${dataCurta(ultimo.inicio)}` : ''} e até hoje.` })
  return (
    <JanelaFormulario titulo="Abrir ciclo novo" fechar={fechar} guardar={guardar} botao="Abrir">
      <p>Normalmente não precisas disto: a app propõe o ciclo quando o ordenado aparece no extrato.</p>
      <div className="campos"><label className="largo"><span>Dia em que o ordenado entrou</span><input type="date" name="data" value={data} max={hojeISO()} onChange={(e) => setData(e.target.value)} /></label></div>
      {valida && <p>{ultimo && `Fecha ${ultimo.etiqueta} na véspera e abre`} {etiquetaDoCiclo(data)}.</p>}
    </JanelaFormulario>
  )
}

function NotaCiclo({ c, fechar }: { c: CicloGuardado; fechar: () => void }) {
  const [texto, setTexto] = useState(c.nota)
  return (
    <JanelaFormulario titulo={`Nota de ${c.etiqueta}`} fechar={fechar} guardar={() => guardarNotaCiclo(c.etiqueta, texto)}>
      <div className="campos"><label className="largo"><span>Nota</span><textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} /></label></div>
    </JanelaFormulario>
  )
}

// ---------- Categorias ----------

export function EditarCategorias({ dados }: { dados: Dados }) {
  const [aberta, setAberta] = useState<Categoria | 'nova' | null>(null)
  const usos = new Map<string, number>()
  for (const m of dados.movimentos) if (m.categoria) usos.set(m.categoria, (usos.get(m.categoria) ?? 0) + 1)
  return (
    <section className="cartao">
      <p>O tipo decide como a categoria conta. Se o mudares, os ciclos antigos também mudam.</p>
      {TIPOS.map((t) => {
        const lista = dados.categorias.filter((c) => c.tipo === t).sort((a, b) => a.nome.localeCompare(b.nome, 'pt'))
        return lista.length > 0 && (
          <details key={t}>
            <summary>{t} ({lista.length})</summary>
            <ul className="lista">
              {lista.map((c) => (
                <li key={c.nome}><button type="button" onClick={() => setAberta(c)}><span className="linha"><span>{c.nome}</span><small>{usos.get(c.nome) ?? 0} mov.</small></span></button></li>
              ))}
            </ul>
          </details>
        )
      })}
      <div className="acoes"><button type="button" className="botao" onClick={() => setAberta('nova')}>Nova categoria</button></div>
      {aberta && <EditarCategoria c={aberta === 'nova' ? null : aberta} usada={aberta !== 'nova' && usos.has(aberta.nome)} fechar={() => setAberta(null)} />}
    </section>
  )
}

function EditarCategoria({ c, usada, fechar }: { c: Categoria | null; usada: boolean; fechar: () => void }) {
  const [nome, setNome] = useState(c?.nome ?? '')
  const [tipo, setTipo] = useState<Tipo | ''>(c?.tipo ?? '')
  const [erro, setErro] = useState('')
  const guardar = () => {
    if (!nome.trim()) return { campo: 'nome', texto: 'Escreve o nome da categoria.' }
    if (!tipo) return { campo: 'tipo', texto: 'Escolhe o tipo.' }
    if (!c) return acrescentarCategoria(nome, tipo)
    return (async () => {
      if (nome !== c.nome) await renomearCategoria(c.nome, nome)
      if (tipo !== c.tipo) await mudarTipoCategoria(nome.trim().replace(/\s+/g, ' '), tipo)
    })()
  }
  return (
    <JanelaFormulario
      titulo={c?.nome ?? 'Nova categoria'} fechar={fechar} guardar={guardar}
      extra={c && !usada && <button type="button" className="botao secundario" onClick={() => apagarCategoria(c.nome).then(fechar, (e: unknown) => setErro(mensagemErro(e)))}>Apagar</button>}
    >
      <div className="campos">
        <CampoTexto nome="Nome" campo="nome" valor={nome} mudar={setNome} largo />
        <label className="largo">
          <span>Tipo</span>
          <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as Tipo)}>
            {!c && <option value="">Escolher…</option>}
            {TIPOS.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
      </div>
      {erro && <p className="aviso" role="alert">{erro}</p>}
    </JanelaFormulario>
  )
}
