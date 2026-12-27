import { useMemo, useState } from 'react'
import { apagarTudo, gravarHistorico } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { lerGestor, type ConteudoExcel } from '../importacao/excel.ts'
import { saldosDeControlo } from '../importacao/plano.ts'
import { verificar } from '../importacao/verificacao.ts'
import { dataCurta } from './comum.tsx'
import { Extratos } from './Extratos.tsx'
import { Regras } from './Regras.tsx'
import { VerificacaoTotais } from './VerificacaoTotais.tsx'

/** Saldos do Excel, completados com os dos extratos importados depois. */
function controlo(dados: Dados) {
  const excel = dados.importacoes.find((i) => i.origem === 'excel')?.id
  const ultimo = new Map<string, string>()
  for (const m of dados.movimentos) if (m.importacaoId === excel && m.data > (ultimo.get(m.conta) ?? '')) ultimo.set(m.conta, m.data)
  return saldosDeControlo(dados.ciclos, dados.saldos, dados.controlos, dados.importacoes, ultimo)
}

export function Historico({ dados }: { dados: Dados }) {
  const [previa, setPrevia] = useState<{ nome: string; conteudo: ConteudoExcel } | null>(null)
  const [ocupado, setOcupado] = useState('')
  const [erro, setErro] = useState('')
  const [aApagar, setAApagar] = useState(false)
  const vazio = dados.movimentos.length === 0
  const importacao = dados.importacoes.find((i) => i.origem === 'excel')
  const verificacao = useMemo(
    () => (vazio ? previa && verificar(previa.conteudo) : verificar({ ...dados, saldos: controlo(dados), totaisExcel: null })),
    [vazio, previa, dados],
  )

  async function executar(texto: string, tarefa: () => Promise<void>) {
    setErro('')
    setOcupado(texto)
    try {
      await tarefa()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Aconteceu um erro inesperado.')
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
      location.hash = '#/mais'
      scrollTo(0, 0)
    })
  const apagar = () =>
    executar('A apagar…', async () => {
      await apagarTudo()
      setAApagar(false)
      scrollTo(0, 0)
    })

  return (
    <>
      <h1>Mais</h1>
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
      )}

      {!vazio && (
        <>
          <Extratos dados={dados} />
          <Regras dados={dados} />
          <section className="cartao">
            <h2>Dados na app</h2>
            {importacao && (
              <p>{importacao.ficheiro}, importado a {new Date(importacao.feitaEm).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' })}</p>
            )}
            <Contagens {...dados} />
            <div className="acoes">
              {aApagar ? (
                <div className="aviso">
                  <p>Isto apaga da app todos os movimentos, correções, notas, ciclos e regras. O teu Excel não é alterado. Queres continuar?</p>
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
        </>
      )}
      {verificacao && <VerificacaoTotais verificacao={verificacao} />}
    </>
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
      {[...contas].sort().map(([c, n]) => <div key={c}><dt>{c}</dt><dd>{n}</dd></div>)}
      <div><dt>Datas</dt><dd>{dataCurta(datas[0]!)} a {dataCurta(datas.at(-1)!)}</dd></div>
      <div><dt>Ciclos</dt><dd>{ciclos.length}</dd></div>
      <div><dt>Categorias</dt><dd>{categorias.length}</dd></div>
      <div><dt>Por classificar</dt><dd>{movimentos.filter((m) => m.categoria === null).length}</dd></div>
    </dl>
  )
}
