import { useMemo, useState } from 'react'
import { desfazerImportacao, gravarPlano, type Movimento } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { formatarValor } from '../calculo/dinheiro.ts'
import { lerExtrato, type Extrato } from '../importacao/extratos.ts'
import { planear, type Decisao, type Plano, type Reconciliacao } from '../importacao/plano.ts'
import { lerTexto } from '../importacao/textos.ts'
import { comSinal, dataCurta } from './comum.tsx'
import { focarAoAparecer } from './foco.ts'

export function Extratos({ dados }: { dados: Dados }) {
  const [extratos, setExtratos] = useState<Extrato[]>([])
  const [decisoes, setDecisoes] = useState<ReadonlyMap<string, Decisao>>(new Map())
  const [ocupado, setOcupado] = useState('')
  const [erros, setErros] = useState<string[]>([])
  const [feito, setFeito] = useState('')
  const [aDesfazer, setADesfazer] = useState(false)
  const plano = useMemo(() => (extratos.length ? planear(extratos, dados, decisoes) : null), [extratos, dados, decisoes])
  const ultima = dados.importacoes.at(-1)
  const anteriores = dados.importacoes.filter((i) => i.origem === 'extrato').reverse()

  const fechar = () => { setExtratos([]); setDecisoes(new Map()) }

  async function abrir(ficheiros: File[]) {
    setErros([])
    setFeito('')
    fechar()
    setOcupado('A ler os extratos…')
    const lidos: Extrato[] = []
    const falhas: string[] = []
    for (const f of ficheiros) {
      try {
        lidos.push(await lerExtrato(f.name, new Uint8Array(await f.arrayBuffer())))
      } catch (e) {
        falhas.push(`${f.name}: ${e instanceof Error ? e.message : 'não consegui ler.'}`)
      }
    }
    setErros(falhas)
    setExtratos(lidos)
    setOcupado('')
  }
  async function executar(texto: string, tarefa: () => Promise<void>, sucesso: string) {
    setErros([])
    setOcupado(texto)
    try {
      await tarefa()
      fechar()
      setADesfazer(false)
      setFeito(sucesso)
    } catch (e) {
      setErros([e instanceof Error ? e.message : 'Aconteceu um erro inesperado. Nada foi gravado.'])
    }
    setOcupado('')
  }

  return (
    <section className="cartao">
      <h2>Importar extratos</h2>
      {!plano && <p>Excel do BPI Net e extrato do Revolut em PDF. Podes escolher vários. São lidos só neste dispositivo e nada é gravado antes de confirmares.</p>}
      <p role="status" className={ocupado || feito ? '' : 'vazio'}>{ocupado || feito}</p>
      {erros.map((e) => <p key={e} className="aviso" role="alert">{e}</p>)}

      {!plano && (
        <label className="botao">
          Escolher extratos
          <input
            type="file"
            multiple
            accept=".xlsx,.pdf,.csv"
            disabled={ocupado !== ''}
            onChange={(e) => {
              const f = [...(e.target.files ?? [])]
              e.target.value = ''
              if (f.length) void abrir(f)
            }}
          />
        </label>
      )}

      {plano && (
        <>
          <Previa plano={plano} semRegras={dados.regras.length === 0} decidir={(id, d) => setDecisoes(new Map(decisoes).set(id, d))} />
          <div className="acoes">
            <button type="button" className="botao" disabled={ocupado !== '' || !mudaAlgo(plano)}
              onClick={() => executar('A gravar…', () => gravarPlano(plano), `✓ Gravado: ${contar(plano.novos.length, 'movimento novo', 'movimentos novos')}.`)}>
              {plano.novos.length ? `Gravar ${contar(plano.novos.length, 'movimento', 'movimentos')}` : 'Gravar'}
            </button>
            <button type="button" className="botao secundario" disabled={ocupado !== ''} onClick={fechar}>Cancelar</button>
          </div>
        </>
      )}

      {!plano && anteriores.length > 0 && (
        <details>
          <summary>Importações feitas ({anteriores.length})</summary>
          <ul className="regras">
            {anteriores.map((i) => (
              <li key={i.id}>
                <strong>{i.ficheiro}</strong>
                <small>
                  {new Date(i.feitaEm).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}
                  {' · '}{contar(dados.movimentos.filter((m) => m.importacaoId === i.id).length, 'movimento', 'movimentos')}
                </small>
                {i.id === ultima?.id && (aDesfazer ? (
                  <div className="aviso" ref={focarAoAparecer}>
                    <p>Tiro da app os movimentos que esta importação trouxe, com as correções que lhes fizeste. O resto fica como estava. Queres continuar?</p>
                    <div className="acoes">
                      <button type="button" className="botao perigo" disabled={ocupado !== ''} onClick={() => executar('A desfazer…', () => desfazerImportacao(i.id), '✓ Importação desfeita.')}>Desfazer</button>
                      <button type="button" className="botao secundario" onClick={() => setADesfazer(false)}>Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="botao secundario" onClick={() => setADesfazer(true)}>Desfazer esta importação</button>
                ))}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

const contar = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`
const mudaAlgo = (p: Plano) => p.novos.length + p.alterados.length + p.removidos.length + p.poupancas.length > 0

function Previa({ plano: p, semRegras, decidir }: { plano: Plano; semRegras: boolean; decidir: (id: string, d: Decisao) => void }) {
  const pendentes = p.novos.filter((m) => m.pendente).length
  const porClassificar = p.novos.filter((m) => m.categoria === null)
  const classificados = p.novos.filter((m) => m.categoria !== null)
  const contagens: [string, number][] = [
    ['Novos', p.novos.length],
    ['Repetidos, já na app', p.repetidos],
    ['Já somados noutra linha do Excel', p.jaSomados],
    ['Pendentes', pendentes],
    ['Por classificar', porClassificar.length],
  ]
  if (p.confirmados.length) contagens.push(['Pendentes que passaram a definitivos', p.confirmados.length])
  if (p.removidos.length) contagens.push(['Pendentes que desapareceram', p.removidos.length])
  return (
    <>
      <p>{p.ficheiros.join(', ')}</p>
      <dl>{contagens.map(([nome, n]) => <div key={nome}><dt>{nome}</dt><dd>{n}</dd></div>)}</dl>
      {!mudaAlgo(p) && <p className="certo">✓ Já tinhas tudo. Não há nada para gravar.</p>}
      {p.novos.length === 0 && p.alterados.length > 0 && (
        <p>Não há movimentos novos. Se gravares, a app aprende como os bancos escrevem {contar(p.alterados.length, 'movimento', 'movimentos')} e propõe regras melhores.</p>
      )}
      {semRegras && p.novos.length > 0 && <p className="aviso">Ainda não aprovaste regras, por isso quase tudo fica por classificar. Podes gravar na mesma: ao aprovares as regras, elas classificam o que faltar.</p>}
      {p.avisos.map((a) => <p key={a} className="aviso">{a}</p>)}

      <h3>Saldos</h3>
      {p.reconciliacoes.map((r) => <Saldo key={r.ficheiro} r={r} />)}
      {p.poupancas.map((s) => <p key={s.conta}>{s.conta}: fica com {formatarValor(s.saldo)} a {dataCurta(s.data!)}.</p>)}

      {p.duvidas.length > 0 && (
        <>
          <h3>Preciso da tua ajuda ({p.duvidas.length})</h3>
          <p>Têm o mesmo valor de um movimento que já está na app, mas a data é diferente.</p>
          <ul className="regras">
            {p.duvidas.map((d) => (
              <li key={d.id}>
                <span className="linha"><strong>{lerTexto(d.linha.original).titulo}</strong><b>{comSinal(d.linha.valor)}</b></span>
                <small>No extrato: {dataCurta(d.linha.data)}. Na app: {d.existente.descricao}, {dataCurta(d.existente.data)}.</small>
                <div className="filtros" role="group" aria-label={`É o mesmo movimento? ${lerTexto(d.linha.original).titulo}, ${comSinal(d.linha.valor)}`}>
                  <button type="button" aria-pressed={d.decisao === 'mesmo'} onClick={() => decidir(d.id, 'mesmo')}>É o mesmo</button>
                  <button type="button" aria-pressed={d.decisao === 'novo'} onClick={() => decidir(d.id, 'novo')}>É outro</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Grupo titulo="Novos por classificar" lista={porClassificar} />
      <Grupo titulo="Novos já classificados" lista={classificados} />
      <Grupo titulo="Pendentes que passaram a definitivos" lista={p.confirmados} />
      <Grupo titulo="Pendentes que saem da app" lista={p.removidos} />
    </>
  )
}

function Grupo({ titulo, lista }: { titulo: string; lista: Movimento[] }) {
  if (lista.length === 0) return null
  return (
    <details>
      <summary>{titulo} ({lista.length})</summary>
      <ul className="regras">
        {lista.map((m) => (
          <li key={m.id}>
            <span className="linha"><span>{m.descricao}</span><b>{comSinal(m.valor)}</b></span>
            <small>{dataCurta(m.data)} · {m.conta}{m.categoria && ` · ${m.categoria}`}{m.pendente && ' · pendente'}</small>
          </li>
        ))}
      </ul>
    </details>
  )
}

function Saldo({ r }: { r: Reconciliacao }) {
  if (r.app === null) return <p className="aviso">{r.conta}: não tenho um saldo de partida para comparar com o extrato.</p>
  const diferenca = r.app - r.extrato
  if (diferenca === 0) return <p className="certo">✓ {r.conta}: {formatarValor(r.extrato)} a {dataCurta(r.data)}, igual ao extrato.</p>
  const explicada = r.semPar.reduce((s, m) => s + m.valor, 0) === diferenca
  return (
    <div className="aviso">
      <p><strong>{r.conta}: diferença de {comSinal(diferenca)} a {dataCurta(r.data)}</strong></p>
      <p>{r.ficheiro}: {formatarValor(r.extrato)} no extrato, {formatarValor(r.app)} na app.</p>
      {r.semPar.length === 0 ? <p>Não encontrei movimentos que a expliquem. Pode faltar um extrato anterior ou haver uma resposta por rever.</p> : (
        <>
          <p>{explicada ? 'É explicada por movimentos que estão na app e que este extrato ainda não mostrava:' : 'Estão na app, mas não neste extrato:'}</p>
          <ul>{r.semPar.map((m) => <li key={m.id}>{dataCurta(m.data)} · {m.descricao} · {comSinal(m.valor)}</li>)}</ul>
        </>
      )}
    </div>
  )
}
