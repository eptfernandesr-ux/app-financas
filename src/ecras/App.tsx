import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useDados, type Dados } from '../armazenamento/useDados.ts'
import type { Escolha } from '../calculo/analise.ts'
import { escolhaInicial, montarPainel } from '../calculo/painel.ts'
import { Categorias } from './Categorias.tsx'
import { useAnunciarEcra, useFocoGuardado } from './foco.ts'
import { AvisoVersaoNova } from './Instalar.tsx'
import { Mais } from './Mais.tsx'
import { Movimentos } from './Movimentos.tsx'
import { NovoCiclo } from './NovoCiclo.tsx'
import { EcraPainel } from './Painel.tsx'
import { Poupanca } from './Poupanca.tsx'

const SEPARADORES: [string, string, ReactNode][] = [
  ['painel', 'Painel', <path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />],
  ['categorias', 'Categorias', <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />],
  ['movimentos', 'Movimentos', <path d="M4 6h16M4 12h16M4 18h10" />],
  ['poupanca', 'Poupança', <path d="M19 6a8 8 0 1 0 0 12M3 10h11M3 14h11" />],
  ['mais', 'Mais', <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="4" />],
]

/** O endereço depois de `#` guarda o ecrã, para o botão de voltar do telemóvel funcionar. */
function useRota(): string[] {
  const hash = useSyncExternalStore(
    (avisar) => {
      addEventListener('hashchange', avisar)
      return () => removeEventListener('hashchange', avisar)
    },
    () => location.hash,
  )
  return useMemo(() => {
    try {
      return hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
    } catch {
      return []
    }
  }, [hash])
}

export function App() {
  const dados = useDados()
  const rota = useRota()
  const vazia = dados !== undefined && !('erro' in dados) && dados.movimentos.length === 0
  const separador = vazia ? 'mais' : SEPARADORES.some(([id]) => id === rota[0]) ? rota[0]! : 'painel'
  // Com chavetas: nos browsers recentes `scrollTo` devolve uma promessa, que o React não aceita aqui.
  useEffect(() => { scrollTo(0, 0) }, [rota])
  useAnunciarEcra(dados === undefined ? null : `${vazia}/${separador}/${rota.slice(1).join('/')}`)
  useFocoGuardado()

  return (
    <div className="app">
      {/* Antes do conteúdo para o teclado lá chegar logo; no telemóvel, o CSS mostra-o em baixo. */}
      <nav aria-label="Ecrãs">
        {SEPARADORES.map(([id, nome, icone]) => (
          <a key={id} href={`#/${id}`} aria-current={separador === id ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{icone}</svg>
            {nome}
          </a>
        ))}
      </nav>
      <main>
        <AvisoVersaoNova />
        {dados !== undefined && !('erro' in dados) && <NovoCiclo dados={dados} />}
        {dados === undefined ? <p role="status">A abrir…</p>
          : 'erro' in dados ? <p className="aviso" role="alert">Não consegui abrir os dados neste browser. {dados.erro}</p>
            : separador === 'mais' ? <Mais dados={dados} pagina={rota[1]} />
              : separador === 'poupanca' ? <Poupanca dados={dados} />
                : <Consulta dados={dados} separador={separador} detalhe={rota[1]} />}
      </main>
    </div>
  )
}

// O período fica aqui fora dos ecrãs para se manter ao mudar de separador.
let periodoEscolhido: Escolha | null = null

function Consulta({ dados, separador, detalhe }: { dados: Dados; separador: string; detalhe: string | undefined }) {
  const [escolha, setEscolha] = useState<Escolha>(() => periodoEscolhido ?? escolhaInicial(dados.ciclos))
  const mudar = (e: Escolha) => {
    periodoEscolhido = e
    setEscolha(e)
  }
  const painel = useMemo(() => montarPainel(dados, escolha), [dados, escolha])
  const comum = { dados, painel, escolha, mudar }
  if (separador === 'movimentos') return <Movimentos dados={dados} soPorClassificar={detalhe === 'por-classificar'} />
  if (separador === 'categorias') return <Categorias {...comum} aberta={detalhe} />
  return <EcraPainel {...comum} />
}
