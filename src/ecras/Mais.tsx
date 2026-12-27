import type { ReactNode } from 'react'
import type { Dados } from '../armazenamento/useDados.ts'
import { AvisoCopia, CopiaSeguranca, Restaurar } from './Copia.tsx'
import { Ciclos, EditarCategorias, EditarMetas } from './Definicoes.tsx'
import { Extratos } from './Extratos.tsx'
import { Historico } from './Historico.tsx'
import { Instalar } from './Instalar.tsx'
import { Regras } from './Regras.tsx'

const PAGINAS: [string, string, string, (dados: Dados) => ReactNode][] = [
  ['regras', 'Regras de classificação', 'Como os extratos são classificados', (d) => <Regras dados={d} />],
  ['categorias', 'Categorias', 'Nomes e tipos', (d) => <EditarCategorias dados={d} />],
  ['ciclos', 'Ciclos', 'Datas e notas', (d) => <Ciclos dados={d} />],
  ['metas', 'Metas e alertas', '50/30/20, alertas e fundo de emergência', (d) => <EditarMetas dados={d} />],
  ['copia', 'Cópia de segurança e Excel', 'Guardar, restaurar e exportar', (d) => <CopiaSeguranca dados={d} />],
  ['instalar', 'Instalar e usar sem internet', 'Pôr a app no telemóvel', () => <Instalar />],
  ['dados', 'Dados e verificação', 'O que está na app e se os saldos batem certo', (d) => <Historico dados={d} />],
]

export function Mais({ dados, pagina }: { dados: Dados; pagina: string | undefined }) {
  if (dados.movimentos.length === 0) {
    return (
      <>
        <h1>Começar</h1>
        <Instalar />
        <Historico dados={dados} />
        <Restaurar dados={dados} />
      </>
    )
  }
  const aberta = PAGINAS.find(([id]) => id === pagina)
  if (aberta) {
    return (
      <>
        <a className="voltar" href="#/mais">‹ Mais</a>
        <h1>{aberta[1]}</h1>
        {aberta[3](dados)}
      </>
    )
  }
  return (
    <>
      <h1>Mais</h1>
      <AvisoCopia dados={dados} />
      <Extratos dados={dados} />
      <ul className="lista cartao">
        {PAGINAS.map(([id, nome, descricao]) => <li key={id}><a href={`#/mais/${id}`}>{nome} ›<small>{descricao}</small></a></li>)}
      </ul>
    </>
  )
}
