import { useCallback, useEffect, useState } from 'react'
import { apagarTudo, bd, gravarHistorico, type Importacao, type Movimento } from '../armazenamento/bd.ts'
import type { CategoriaExcel, ConteudoExcel, SaldoCiclo } from '../importacao/excel.ts'
import { lerGestor } from '../importacao/excel.ts'
import { verificar } from '../importacao/verificacao.ts'
import type { Ciclo } from '../calculo/tipos.ts'
import { Regras } from './Regras.tsx'
import { VerificacaoTotais } from './VerificacaoTotais.tsx'

interface Guardado {
  importacao: Importacao | undefined
  movimentos: Movimento[]
  categorias: CategoriaExcel[]
  ciclos: Ciclo[]
  saldos: SaldoCiclo[]
}

const mensagem = (e: unknown) => (e instanceof Error ? e.message : 'Aconteceu um erro inesperado.')
const dataCurta = (d: string) => d.split('-').reverse().join('/')

export function Historico() {
  const [guardado, setGuardado] = useState<Guardado | null>(null)
  const [previa, setPrevia] = useState<{ nome: string; conteudo: ConteudoExcel } | null>(null)
  const [ocupado, setOcupado] = useState('')
  const [erro, setErro] = useState('')
  const [aApagar, setAApagar] = useState(false)

  const carregar = useCallback(async () => {
    try {
      const [importacao, movimentos, categorias, ciclos, saldos] = await Promise.all([
        bd.importacoes.toCollection().first(),
        bd.movimentos.toArray(),
        bd.categorias.toArray(),
        bd.ciclos.orderBy('inicio').toArray(),
        bd.saldos.toArray(),
      ])
      setGuardado({ importacao, movimentos, categorias, ciclos, saldos })
    } catch (e) {
      setErro(`Não consegui abrir os dados neste browser. ${mensagem(e)}`)
    }
  }, [])
  useEffect(() => void carregar(), [carregar])

  async function executar(texto: string, tarefa: () => Promise<void>) {
    setErro('')
    setOcupado(texto)
    try {
      await tarefa()
    } catch (e) {
      setErro(mensagem(e))
    } finally {
      setOcupado('')
    }
  }

  const abrir = (ficheiro: File) =>
    executar('A ler o Excel…', async () => {
      setPrevia(null)
      setPrevia({ nome: ficheiro.name, conteudo: lerGestor(new Uint8Array(await ficheiro.arrayBuffer())) })
    })
  const gravar = () =>
    executar('A gravar…', async () => {
      await gravarHistorico(previa!.conteudo, previa!.nome)
      // Pede ao browser que não apague os dados por falta de espaço.
      await navigator.storage?.persist?.().catch(() => false)
      setPrevia(null)
      await carregar()
      scrollTo(0, 0)
    })
  const apagar = () =>
    executar('A apagar…', async () => {
      await apagarTudo()
      setAApagar(false)
      await carregar()
      scrollTo(0, 0)
    })

  const vazio = guardado !== null && guardado.movimentos.length === 0
  return (
    <main>
      <h1>Histórico</h1>
      {erro && <p className="aviso" role="alert">{erro}</p>}
      <p role="status" className={ocupado ? '' : 'vazio'}>{ocupado}</p>

      {vazio && !previa && (
        <section className="cartao">
          <h2>Importar o Excel</h2>
          <p>Escolhe o ficheiro Gestor_Financas_Pessoais. É lido só neste dispositivo e nada é gravado antes de confirmares.</p>
          <label className="botao">
            Escolher ficheiro
            <input
              type="file"
              accept=".xlsx"
              disabled={ocupado !== ''}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void abrir(f)
              }}
            />
          </label>
        </section>
      )}

      {vazio && previa && (
        <>
          <section className="cartao">
            <h2>Vai entrar</h2>
            <p>{previa.nome}</p>
            <Contagens {...previa.conteudo} />
            {previa.conteudo.avisos.length > 0 && (
              <div className="aviso">
                <strong>Vê isto antes de gravar</strong>
                <ul>{previa.conteudo.avisos.map((a) => <li key={a}>{a}</li>)}</ul>
              </div>
            )}
            <div className="acoes">
              <button className="botao" disabled={ocupado !== ''} onClick={gravar}>Gravar na app</button>
              <button className="botao secundario" disabled={ocupado !== ''} onClick={() => setPrevia(null)}>Cancelar</button>
            </div>
          </section>
          <VerificacaoTotais verificacao={verificar(previa.conteudo)} />
        </>
      )}

      {guardado && !vazio && (
        <>
          <section className="cartao">
            <h2>Gravado neste dispositivo</h2>
            {guardado.importacao && (
              <p>{guardado.importacao.ficheiro}, importado a {new Date(guardado.importacao.feitaEm).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}</p>
            )}
            <Contagens {...guardado} />
            <div className="acoes">
              {aApagar ? (
                <div className="aviso">
                  <p>Isto apaga da app todos os movimentos, ciclos e regras. O teu Excel não é alterado. Queres continuar?</p>
                  <div className="acoes">
                    <button className="botao perigo" disabled={ocupado !== ''} onClick={apagar}>Apagar tudo</button>
                    <button className="botao secundario" onClick={() => setAApagar(false)}>Cancelar</button>
                  </div>
                </div>
              ) : (
                <button className="botao secundario" onClick={() => setAApagar(true)}>Apagar e importar de novo</button>
              )}
            </div>
          </section>
          <VerificacaoTotais verificacao={verificar({ ...guardado, totaisExcel: null })} />
          <Regras movimentos={guardado.movimentos} categorias={guardado.categorias} />
        </>
      )}
    </main>
  )
}

function Contagens({ movimentos, categorias, ciclos }: {
  movimentos: readonly { data: string; conta: string; categoria: string | null }[]
  categorias: readonly unknown[]
  ciclos: readonly unknown[]
}) {
  const contas = new Map<string, number>()
  for (const m of movimentos) contas.set(m.conta, (contas.get(m.conta) ?? 0) + 1)
  const datas = movimentos.map((m) => m.data).sort()
  return (
    <dl>
      <div><dt>Movimentos</dt><dd>{movimentos.length}</dd></div>
      {[...contas].map(([c, n]) => <div key={c}><dt>{c}</dt><dd>{n}</dd></div>)}
      <div><dt>Datas</dt><dd>{dataCurta(datas[0]!)} a {dataCurta(datas.at(-1)!)}</dd></div>
      <div><dt>Ciclos</dt><dd>{ciclos.length}</dd></div>
      <div><dt>Categorias</dt><dd>{categorias.length}</dd></div>
      <div><dt>Por classificar</dt><dd>{movimentos.filter((m) => m.categoria === null).length}</dd></div>
    </dl>
  )
}
