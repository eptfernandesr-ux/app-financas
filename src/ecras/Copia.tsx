import { useState } from 'react'
import { registarCopia } from '../armazenamento/bd.ts'
import { criarCopia, DIAS_ENTRE_COPIAS, diasDesdeCopia, escreverCopia, estaCifrada, lerCopia, restaurarCopia, type Copia } from '../armazenamento/copia.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { folhasParaExportar } from '../calculo/exportar.ts'
import { criarXlsx } from '../ficheiros/criarXlsx.ts'
import { eIOS } from '../instalacao.ts'
import { dataCurta, dataHora, hojeISO, MensagemErro, mensagemErro, type Falha } from './comum.tsx'

/** Entrega o ficheiro ao utilizador e diz onde ficou. `null` se a pessoa desistiu. */
async function entregar(bytes: Uint8Array<ArrayBuffer>, nome: string, tipo: string): Promise<string | null> {
  // Numa app instalada no iPhone, a descarga normal pode não funcionar: abre-se o menu Partilhar, onde há "Guardar em Ficheiros".
  const ficheiro = new File([bytes], nome, { type: tipo })
  if (eIOS() && navigator.canShare?.({ files: [ficheiro] })) {
    try {
      await navigator.share({ files: [ficheiro] })
      return 'Confirma que ficou onde escolheste.'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return null
    }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return eIOS() ? 'Confirma que está na app Ficheiros, em Descargas.' : 'Confirma que está na pasta Transferências.'
}

export function AvisoCopia({ dados }: { dados: Dados }) {
  const dias = diasDesdeCopia(dados.ultimaCopia, Date.now())
  if (dados.movimentos.length === 0 || (dias !== null && dias <= DIAS_ENTRE_COPIAS)) return null
  return (
    <p className="aviso">
      {dias === null ? 'Ainda não fizeste nenhuma cópia de segurança.' : `A última cópia de segurança tem ${dias} dias.`} O browser pode apagar os dados. <a className="voltar" href="#/mais/copia">Fazer cópia</a>
    </p>
  )
}

/** `campo` é o `name` do campo a assinalar. */
class ErroDeCampo extends Error {
  campo: string
  constructor(campo: string, texto: string) {
    super(texto)
    this.campo = campo
  }
}

function useTarefa() {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<Falha | null>(null)
  const [feito, setFeito] = useState('')
  async function correr(tarefa: () => Promise<string>) {
    setErro(null)
    setFeito('')
    setOcupado(true)
    try {
      setFeito(await tarefa())
    } catch (e) {
      setErro({ texto: mensagemErro(e), campo: e instanceof ErroDeCampo ? e.campo : undefined })
    }
    setOcupado(false)
  }
  return { ocupado, erro, feito, correr }
}

export function CopiaSeguranca({ dados }: { dados: Dados }) {
  return (
    <div className="grelha">
      <Guardar dados={dados} />
      <Restaurar dados={dados} />
      <Excel dados={dados} />
    </div>
  )
}

function Guardar({ dados }: { dados: Dados }) {
  const [proteger, setProteger] = useState(true)
  const [palavra, setPalavra] = useState('')
  const [repetida, setRepetida] = useState('')
  const { ocupado, erro, feito, correr } = useTarefa()
  const guardar = () => correr(async () => {
    if (proteger && palavra.length < 8) throw new ErroDeCampo('palavra', 'A palavra-passe precisa de pelo menos 8 caracteres.')
    if (proteger && palavra !== repetida) throw new ErroDeCampo('repetida', 'As duas palavras-passe não são iguais.')
    const copia = await criarCopia()
    const nome = `financas-${hojeISO()}.financas`
    const onde = await entregar(await escreverCopia(copia, proteger ? palavra : ''), nome, 'application/octet-stream')
    if (onde === null) return ''
    await registarCopia(copia.criadaEm)
    setPalavra('')
    setRepetida('')
    return `✓ Cópia criada: ${nome}. ${onde} Guarda-a também noutro sítio.`
  })
  return (
    <section className="cartao">
      <h2>Fazer cópia de segurança</h2>
      <p>{dados.ultimaCopia ? `Última cópia: ${dataHora(dados.ultimaCopia)}.` : 'Ainda não fizeste nenhuma cópia.'} O ficheiro leva tudo: movimentos, correções, regras, ciclos, metas, poupanças e planos. Serve também para passar os dados entre o computador e o telemóvel.</p>
      <form onSubmit={(e) => { e.preventDefault(); void guardar() }}>
        <label className="visto"><input type="checkbox" checked={proteger} onChange={() => setProteger(!proteger)} /><span>Proteger com palavra-passe</span></label>
        {proteger ? (
          <>
            <div className="campos">
              <label><span>Palavra-passe</span><input type="password" name="palavra" autoComplete="new-password" value={palavra} onChange={(e) => setPalavra(e.target.value)} /></label>
              <label><span>Repetir</span><input type="password" name="repetida" autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} /></label>
            </div>
            <p className="aviso">Guarda bem a palavra-passe. Sem ela, ninguém consegue recuperar esta cópia.</p>
          </>
        ) : <p className="aviso">Sem palavra-passe, quem tiver o ficheiro pode ver todos os teus movimentos.</p>}
        <MensagemErro falha={erro} />
        <div className="acoes"><button type="submit" className="botao" disabled={ocupado}>{ocupado ? 'A criar…' : 'Criar cópia'}</button></div>
        <p role="status" className={feito ? 'certo seguinte' : 'vazio'}>{feito}</p>
      </form>
    </section>
  )
}

const ultimoMovimento = (lista: readonly { data: string }[]) => lista.reduce((m, x) => (x.data > m ? x.data : m), '')

export function Restaurar({ dados }: { dados: Dados }) {
  const [ficheiro, setFicheiro] = useState<{ nome: string; bytes: Uint8Array<ArrayBuffer> } | null>(null)
  const [palavra, setPalavra] = useState('')
  const [copia, setCopia] = useState<Copia | null>(null)
  const { ocupado, erro, feito, correr } = useTarefa()
  const vazia = dados.movimentos.length === 0
  const fechar = () => { setFicheiro(null); setCopia(null); setPalavra('') }

  const escolher = (f: File) => correr(async () => {
    fechar()
    const bytes = new Uint8Array(await f.arrayBuffer())
    if (!estaCifrada(bytes)) setCopia(await lerCopia(bytes))
    setFicheiro({ nome: f.name, bytes })
    return ''
  })
  const abrir = () => correr(async () => { setCopia(await lerCopia(ficheiro!.bytes, palavra).catch((e: unknown) => { throw new ErroDeCampo('palavraDaCopia', mensagemErro(e)) })); setPalavra(''); return '' })
  const restaurar = () => correr(async () => {
    await restaurarCopia(copia!)
    await navigator.storage?.persist?.().catch(() => false)
    fechar()
    return '✓ Cópia restaurada.'
  })

  const movimentos = (copia?.tabelas.movimentos ?? []) as { data: string }[]
  const alteracao = (copia?.tabelas.definicoes as { chave: string; valor: string }[] | undefined)?.find((d) => d.chave === 'ultimaAlteracao')?.valor
  const appMaisRecente = !vazia && copia !== null && (dados.ultimaAlteracao ?? '') > copia.criadaEm
  return (
    <section className="cartao">
      <h2>Restaurar uma cópia</h2>
      {!ficheiro && <p>Escolhe um ficheiro .financas. {vazia ? 'Nada é gravado antes de confirmares.' : 'Restaurar substitui tudo o que está na app, mas só depois de confirmares.'}</p>}
      <MensagemErro falha={erro} />
      <p role="status" className={feito ? 'certo' : 'vazio'}>{feito}</p>
      {!ficheiro && (
        <label className="botao secundario">
          Escolher cópia
          <input type="file" disabled={ocupado} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void escolher(f) }} />
        </label>
      )}
      {ficheiro && !copia && (
        <form onSubmit={(e) => { e.preventDefault(); void abrir() }}>
          <p>{ficheiro.nome} está protegido.</p>
          <div className="campos"><label className="largo"><span>Palavra-passe da cópia</span><input type="password" name="palavraDaCopia" autoComplete="off" value={palavra} onChange={(e) => setPalavra(e.target.value)} /></label></div>
          <div className="acoes">
            <button type="submit" className="botao" disabled={ocupado || !palavra}>{ocupado ? 'A abrir…' : 'Abrir'}</button>
            <button type="button" className="botao secundario" onClick={fechar}>Cancelar</button>
          </div>
        </form>
      )}
      {ficheiro && copia && (
        <>
          <div className="rolar">
            <table>
              <thead><tr><th scope="col"></th><th scope="col">Cópia</th><th scope="col">Na app</th></tr></thead>
              <tbody>
                <tr><th scope="row">Cópia feita</th><td>{dataHora(copia.criadaEm)}</td><td>–</td></tr>
                <tr><th scope="row">Última alteração</th><td>{alteracao ? dataHora(alteracao) : '–'}</td><td>{dados.ultimaAlteracao ? dataHora(dados.ultimaAlteracao) : '–'}</td></tr>
                <tr><th scope="row">Último movimento</th><td>{dataCurta(ultimoMovimento(movimentos))}</td><td>{vazia ? '–' : dataCurta(ultimoMovimento(dados.movimentos))}</td></tr>
                <tr><th scope="row">Movimentos</th><td>{movimentos.length}</td><td>{dados.movimentos.length}</td></tr>
              </tbody>
            </table>
          </div>
          {appMaisRecente && <p className="aviso">Os dados na app foram alterados depois desta cópia. Se restaurares, perdes essas alterações.</p>}
          <p>{vazia ? 'A app está vazia, por isso nada se perde.' : 'Restaurar apaga o que está na app e põe o conteúdo da cópia. Não dá para voltar atrás.'}</p>
          <div className="acoes">
            <button type="button" className={`botao ${vazia ? '' : 'perigo'}`} disabled={ocupado} onClick={() => void restaurar()}>{vazia ? 'Restaurar' : 'Substituir tudo'}</button>
            <button type="button" className="botao secundario" disabled={ocupado} onClick={fechar}>Cancelar</button>
          </div>
        </>
      )}
    </section>
  )
}

function Excel({ dados }: { dados: Dados }) {
  const { ocupado, erro, feito, correr } = useTarefa()
  const exportar = () => correr(async () => {
    const nome = `financas-${hojeISO()}.xlsx`
    const onde = await entregar(criarXlsx(folhasParaExportar(dados)), nome, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    return onde === null ? '' : `✓ Criado: ${nome}. ${onde}`
  })
  return (
    <section className="cartao">
      <h2>Exportar para Excel</h2>
      <p>Um ficheiro com duas folhas: todos os movimentos e o resumo por ciclo. É para consultares fora da app; não serve para restaurar. Não tem palavra-passe.</p>
      <MensagemErro falha={erro} />
      <div className="acoes"><button type="button" className="botao secundario" disabled={ocupado} onClick={() => void exportar()}>Exportar</button></div>
      <p role="status" className={feito ? 'certo seguinte' : 'vazio'}>{feito}</p>
    </section>
  )
}
