import type { Celula, FolhaNova } from '../ficheiros/criarXlsx.ts'
import { cicloDaData, emCurso } from './ciclos.ts'
import { montarPainel, type DadosPainel } from './painel.ts'
import { mapaDeTipos, tipoDoMovimento } from './totais.ts'
import type { MovimentoCalculo } from './tipos.ts'

type Movimento = MovimentoCalculo & { descricao: string; descricaoOriginal: string | null; nota: string; pendente: boolean; ordem: number }

/** Folhas do Excel exportado: os movimentos e o resumo por ciclo. */
export function folhasParaExportar(d: DadosPainel & { movimentos: readonly Movimento[] }): FolhaNova[] {
  const tipos = mapaDeTipos(d.categorias)
  const movimentos = [...d.movimentos].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.ordem - b.ordem))
  const linhas = montarPainel(d, { modo: 'todos' }).porCiclo
  const euros = (centimos: number): Celula => ({ centimos })
  return [
    {
      nome: 'Movimentos',
      colunas: [['Data', 12], ['Conta', 16], ['Descrição', 44], ['Valor (€)', 14], ['Categoria', 28], ['Tipo', 20], ['Ciclo', 10], ['Nota', 30], ['Texto do extrato', 50], ['Pendente', 11]],
      linhas: movimentos.map((m) => [
        { data: m.data }, m.conta, m.descricao, euros(m.valor), m.categoria ?? 'Por classificar', tipoDoMovimento(m, tipos),
        cicloDaData(d.ciclos, m.data)?.etiqueta ?? null, m.nota, m.descricaoOriginal, m.pendente ? 'Sim' : null,
      ]),
    },
    {
      nome: 'Resumo por ciclo',
      colunas: [
        ['Ciclo', 10], ['Início', 12], ['Fim', 12], ['Receitas', 14], ['Fixas', 14], ['Essenciais variáveis', 20], ['Discricionárias', 16], ['Despesas correntes', 19], ['Sobra', 14],
        ['Taxa de poupança', 17], ['Projeto casa', 14], ['Investimento', 14], ['Resultado de caixa', 18], ['Internos', 14], ['Neutros', 14], ['Por classificar', 15], ['Nota', 40],
      ],
      linhas: linhas.map(({ ciclo: c, resumo: r }) => [
        c.etiqueta, { data: c.inicio }, emCurso(c) ? 'em curso' : { data: c.fim! }, euros(r.receitas), euros(r.fixas), euros(r.essenciaisVariaveis), euros(r.discricionarias),
        euros(r.despesasCorrentes), euros(r.sobra), r.taxaPoupanca === null ? '–' : { fracao: r.taxaPoupanca }, euros(r.projetoCasa), euros(r.investimento), euros(r.resultadoCaixa),
        euros(r.internos), euros(r.neutros), euros(r.porClassificar), c.nota ?? null,
      ]),
    },
  ]
}
