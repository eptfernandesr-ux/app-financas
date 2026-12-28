import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Dados } from '../armazenamento/useDados.ts'
import type { Escolha } from '../calculo/analise.ts'
import { emCurso } from '../calculo/ciclos.ts'
import { formatarPercentagem, formatarValor } from '../calculo/dinheiro.ts'
import type { Painel } from '../calculo/painel.ts'
import { TIPOS, type Categoria, type Centimos, type Tipo } from '../calculo/tipos.ts'
import { useJanela } from './foco.ts'

export interface PropsConsulta {
  dados: Dados
  painel: Painel
  escolha: Escolha
  mudar: (e: Escolha) => void
}

/** Bloco de cor de cada tipo. O nome do tipo aparece sempre escrito ao lado. */
export function blocoDoTipo(t: Tipo): 'necessidades' | 'despesas' | 'poupanca' | 'neutro' {
  if (t === 'Fixa' || t === 'Essencial variável') return 'necessidades'
  if (t === 'Discricionária') return 'despesas'
  return t === 'Poupança/Invest.' ? 'poupanca' : 'neutro'
}

export const comSinal = (c: Centimos) => `${c > 0 ? '+' : ''}${formatarValor(c)}`
export const dataCurta = (d: string) => d.split('-').reverse().join('/')
export const ligacaoCategoria = (nome: string) => `#/categorias/${encodeURIComponent(nome)}`

/** `+12,00 € (+10,0%)`. Sem percentagem quando não há base para a calcular. */
export function textoVariacao(atual: Centimos, anterior: Centimos): string {
  const d = atual - anterior
  if (d === 0) return 'igual'
  return anterior > 0 ? `${comSinal(d)} (${d > 0 ? '+' : ''}${formatarPercentagem(d / anterior)})` : comSinal(d)
}

/** Hoje no calendário deste dispositivo. */
export function hojeISO(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })
export const mensagemErro = (e: unknown) => (e instanceof Error ? e.message : 'Aconteceu um erro inesperado.')

/** O que correu mal e, se for culpa de um campo, o `name` dele. */
export interface Falha {
  texto: string
  campo?: string
}

/** Mostra a falha, assinala o campo e leva o foco até ele. Cada tentativa deve trazer um objeto novo. */
export function MensagemErro({ falha }: { falha: Falha | null }) {
  const mensagem = useRef<HTMLParagraphElement>(null)
  const id = useId()
  useEffect(() => {
    if (!falha?.campo) return
    const campo = mensagem.current?.closest('form, dialog, section')?.querySelector<HTMLElement>(`[name="${falha.campo}"]`)
    if (!campo) return
    campo.setAttribute('aria-invalid', 'true')
    campo.setAttribute('aria-describedby', id)
    campo.focus()
    return () => {
      campo.removeAttribute('aria-invalid')
      campo.removeAttribute('aria-describedby')
    }
  }, [falha, id])
  return falha && <p ref={mensagem} id={id} className="aviso" role="alert">{falha.texto}</p>
}

/** Janela com um formulário. `guardar` devolve uma falha se faltar alguma coisa; se correr bem, a janela fecha. */
export function JanelaFormulario({ titulo, fechar, guardar, botao = 'Guardar', extra, children }: {
  titulo: string
  fechar: () => void
  guardar: () => Falha | Promise<void>
  botao?: string
  extra?: ReactNode
  children: ReactNode
}) {
  const janela = useJanela()
  const id = useId()
  const [erro, setErro] = useState<Falha | null>(null)
  const submeter = () => {
    const r = guardar()
    if ('texto' in r) setErro(r)
    else r.then(fechar, (e: unknown) => setErro({ texto: mensagemErro(e) }))
  }
  return (
    <dialog ref={janela} aria-labelledby={id} onClose={fechar}>
      <h2 id={id}>{titulo}</h2>
      <form onSubmit={(e) => { e.preventDefault(); submeter() }}>
        {children}
        <MensagemErro falha={erro} />
        <div className="acoes">
          <button type="submit" className="botao">{botao}</button>
          <button type="button" className="botao secundario" onClick={fechar}>Cancelar</button>
          {extra}
        </div>
      </form>
    </dialog>
  )
}

export function CampoTexto({ nome, campo, valor, mudar, numero = false, largo = false, exemplo }: {
  nome: string
  campo: string
  valor: string
  mudar: (v: string) => void
  numero?: boolean
  largo?: boolean
  exemplo?: string
}) {
  return (
    <label className={largo ? 'largo' : ''}>
      <span>{nome}</span>
      <input type="text" name={campo} inputMode={numero ? 'decimal' : 'text'} value={valor} placeholder={exemplo} onChange={(e) => mudar(e.target.value)} />
    </label>
  )
}

export function OpcoesCategoria({ categorias }: { categorias: readonly Categoria[] }) {
  return TIPOS.map((t) => (
    <optgroup key={t} label={t}>
      {categorias.filter((c) => c.tipo === t).map((c) => <option key={c.nome}>{c.nome}</option>)}
    </optgroup>
  ))
}

export function Barra({ valor, maximo, bloco }: { valor: number; maximo: number; bloco: string }) {
  return (
    <span className="barra" aria-hidden="true">
      <span className={bloco} style={{ width: `${maximo > 0 ? Math.max(0, Math.min(100, (valor / maximo) * 100)) : 0}%` }} />
    </span>
  )
}

export function SeletorPeriodo({ dados, painel, escolha, mudar }: PropsConsulta) {
  const ciclos = [...dados.ciclos].reverse()
  const intervalo = escolha.modo === 'intervalo' ? escolha : null
  const modo = intervalo ? (intervalo.de === intervalo.ate ? 'ciclo' : 'intervalo') : escolha.modo === 'ultimos' ? String(escolha.quantos) : escolha.modo
  const ultimo = painel.periodo.ciclos.at(-1)?.etiqueta ?? ciclos[0]?.etiqueta ?? ''
  const primeiro = painel.periodo.ciclos[0]?.etiqueta ?? ultimo

  function mudarModo(m: string) {
    if (m === 'ciclo') mudar({ modo: 'intervalo', de: ultimo, ate: ultimo })
    else if (m === 'intervalo') {
      // Dois ciclos diferentes, para os dois campos aparecerem.
      const i = dados.ciclos.findIndex((c) => c.etiqueta === ultimo)
      const de = primeiro !== ultimo ? primeiro : (dados.ciclos[i - 1] ?? dados.ciclos[i + 1])?.etiqueta ?? ultimo
      mudar({ modo: 'intervalo', de, ate: ultimo })
    } else if (m === 'completos' || m === 'todos') mudar({ modo: m })
    else mudar({ modo: 'ultimos', quantos: Number(m) as 3 | 6 | 12 })
  }
  const escolherCiclo = (rotulo: string, valor: string, aoMudar: (v: string) => void) => (
    <label>
      <span>{rotulo}</span>
      <select value={valor} onChange={(e) => aoMudar(e.target.value)}>
        {ciclos.map((c) => <option key={c.etiqueta} value={c.etiqueta}>{c.etiqueta}{emCurso(c) ? ' (em curso)' : ''}</option>)}
      </select>
    </label>
  )
  return (
    <div className="periodo">
      <div className="campos">
        <label>
          <span>Período</span>
          <select value={modo} onChange={(e) => mudarModo(e.target.value)}>
            <option value="ciclo">Um ciclo</option>
            <option value="intervalo">De / até</option>
            <option value="3">Últimos 3 ciclos</option>
            <option value="6">Últimos 6 ciclos</option>
            <option value="12">Últimos 12 ciclos</option>
            <option value="completos">Só ciclos completos</option>
            <option value="todos">Todos os ciclos</option>
          </select>
        </label>
        {intervalo && modo === 'ciclo' && escolherCiclo('Ciclo', intervalo.ate, (v) => mudar({ modo: 'intervalo', de: v, ate: v }))}
        {intervalo && modo === 'intervalo' && (
          <>
            {escolherCiclo('De', primeiro, (v) => mudar({ ...intervalo, de: v, ate: ultimo }))}
            {escolherCiclo('Até', ultimo, (v) => mudar({ ...intervalo, de: primeiro, ate: v }))}
          </>
        )}
      </div>
      <p className="legenda">
        {painel.rotulo}
        {painel.periodo.ciclos.length > 0 && ` · ${dataCurta(painel.periodo.ciclos[0]!.inicio)} a ${painel.periodo.ciclos.at(-1)!.fim ? dataCurta(painel.periodo.ciclos.at(-1)!.fim!) : 'hoje'}`}
        {painel.rotuloAnterior ? ` · comparado com ${painel.rotuloAnterior}` : ' · sem histórico suficiente para comparar com um período anterior igual'}
      </p>
      {painel.periodo.temCicloEmCurso && <p className="aviso">Inclui o ciclo em curso: os valores são parciais e ficam fora das médias.</p>}
      {painel.foraDeCiclo > 0 && <p className="aviso">{painel.foraDeCiclo} movimentos têm data fora de todos os ciclos e não entram nestas contas.</p>}
    </div>
  )
}
