// Ecrã provisório da fase 1. Só usa números inventados; é substituído pelo Painel na fase 3.
import { useEffect, useState } from 'react'
import { emCurso } from '../calculo/ciclos.ts'
import { formatarPercentagem, formatarValor } from '../calculo/dinheiro.ts'
import { agruparPorCiclo, mapaDeTipos, resumir } from '../calculo/totais.ts'
import type { Categoria, Ciclo, MovimentoCalculo } from '../calculo/tipos.ts'
import { bd } from '../armazenamento/bd.ts'

const categorias: Categoria[] = [
  { nome: 'Ordenado', tipo: 'Receita' },
  { nome: 'Casa', tipo: 'Fixa' },
  { nome: 'Mercearia', tipo: 'Essencial variável' },
  { nome: 'Restaurantes', tipo: 'Discricionária' },
  { nome: 'Entre contas', tipo: 'Interno' },
]
const ciclos: Ciclo[] = [
  { etiqueta: 'fev-30', inicio: '2030-01-24', fim: '2030-02-21' },
  { etiqueta: 'mar-30', inicio: '2030-02-22', fim: null },
]
const mov = (data: string, categoria: string, valor: number): MovimentoCalculo => ({ data, conta: 'Exemplo', categoria, valor })
const movimentos = [
  mov('2030-01-24', 'Ordenado', 150000),
  mov('2030-02-01', 'Casa', -45000),
  mov('2030-02-05', 'Mercearia', -23450),
  mov('2030-02-10', 'Restaurantes', -6000),
  mov('2030-02-12', 'Restaurantes', 1500),
  mov('2030-02-15', 'Entre contas', -20000),
  mov('2030-02-22', 'Ordenado', 150000),
  mov('2030-03-01', 'Casa', -45000),
]

export function Demonstracao() {
  const [estado, setEstado] = useState('A abrir a base de dados…')
  useEffect(() => {
    bd.movimentos.count().then(
      (n) => setEstado(`Base de dados pronta neste dispositivo, com ${n} movimentos.`),
      () => setEstado('Não consegui abrir a base de dados neste browser.'),
    )
  }, [])

  const { porCiclo } = agruparPorCiclo(movimentos, ciclos)
  const tipos = mapaDeTipos(categorias)
  return (
    <main>
      <h1>Finanças</h1>
      <p role="status">{estado}</p>
      <p>Demonstração com números inventados. Os teus dados entram na fase 2.</p>
      <div className="cartoes">
        {ciclos.map((c) => {
          const r = resumir(porCiclo.get(c.etiqueta)!, tipos)
          return (
            <section className="cartao" key={c.etiqueta}>
              <h2>
                {c.etiqueta} {emCurso(c) && <span>(em curso, valores parciais)</span>}
              </h2>
              <dl>
                <div><dt>Receitas</dt><dd>{formatarValor(r.receitas)}</dd></div>
                <div><dt className="necessidades">Necessidades</dt><dd>{formatarValor(r.necessidades)}</dd></div>
                <div><dt className="despesas">Despesas</dt><dd>{formatarValor(r.discricionarias)}</dd></div>
                <div><dt className="sobra">Sobra</dt><dd>{formatarValor(r.sobra)}</dd></div>
                <div><dt>Taxa de poupança</dt><dd>{formatarPercentagem(r.taxaPoupanca)}</dd></div>
              </dl>
            </section>
          )
        })}
      </div>
    </main>
  )
}
