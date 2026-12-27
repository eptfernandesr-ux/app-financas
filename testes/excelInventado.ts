// Excel inventado, com a mesma estrutura do verdadeiro. Nenhum nome ou valor é real.
import { strToU8, zipSync } from 'fflate'

type Celula = string | number | null
export type Folhas = Record<string, Record<number, Celula[]>>

const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

export function criarXlsx(folhas: Folhas): Uint8Array {
  const nomes = Object.keys(folhas)
  const ficheiros: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(`<workbook><sheets>${nomes.map((n, i) => `<sheet name="${escapar(n)}" sheetId="${i + 1}" r:id="rId${i}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships>${nomes.map((_, i) => `<Relationship Id="rId${i}" Target="/xl/worksheets/s${i}.xml"/>`).join('')}</Relationships>`),
  }
  nomes.forEach((n, i) => {
    const linhas = Object.entries(folhas[n]!).map(([l, celulas]) => {
      const xml = celulas.map((c, j) => {
        const ref = `${String.fromCharCode(65 + j)}${l}`
        if (c === null) return ''
        return typeof c === 'number' ? `<c r="${ref}"><v>${c}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${escapar(c)}</t></is></c>`
      })
      return `<row r="${l}">${xml.join('')}</row>`
    })
    ficheiros[`xl/worksheets/s${i}.xml`] = strToU8(`<worksheet><sheetData>${linhas.join('')}</sheetData></worksheet>`)
  })
  return zipSync(ficheiros)
}

// 47506 = 23/01/2030; 47535 = 21/02/2030; 47536 = 22/02/2030.
export const folhasExemplo = (): Folhas => ({
  Movimentos: {
    1: ['Data', 'Conta', 'Descrição', 'Valor (€)', 'Categoria (editável)', 'Tipo', 'Ciclo', 'Nota (opcional)'],
    2: [47506, 'Banco Azul conjunta', 'Fábrica – ordenado', 1000, 'Ordenado'],
    3: [47510, 'Banco Azul conjunta', 'Loja Verde (compras)', -100.1, 'Mercearia'],
    4: [47511, 'Banco Azul conjunta', 'Loja Verde', -50.2, 'Mercearia', null, null, 'com cupão'],
    5: [47512, 'Banco Azul conjunta', 'Portagem', -0.25, 'Estrada'],
    6: [47512, 'Banco Azul conjunta', 'Portagem', -0.25, 'Estrada'],
    7: [47513, 'Banco Azul conjunta', 'MB WAY +351000000001', -2, 'Cafés'],
    8: [47520, 'Banco Azul conjunta', 'Bazar', -10, 'Mercearia'],
    9: [47521, 'Banco Azul conjunta', 'Bazar (presente)', -20, 'Cafés', 'Neutro'],
    10: [47536, 'Banco Azul conjunta', 'Fábrica – ordenado', 1000, 'Ordenado'],
    11: [47540, 'Banco Azul conjunta', 'Transferência para o Sr. Exemplo', -5, 'Cafés'],
  },
  Categorias: {
    1: ['Categoria', 'Tipo (editável)', 'Regra / exemplos'],
    2: ['Ordenado', 'Receita'],
    3: ['Mercearia', 'Essencial variável', 'Lojas de bairro.'],
    4: ['Estrada', 'Essencial variável'],
    5: ['Cafés', 'Discricionária', 'MB WAY de 1-9 € para telemóveis.'],
  },
  Definições: {
    5: ['Ciclo (etiqueta)', 'Início', 'Fim', 'Dias', 'Estado', 'Notas'],
    6: [null, 47506, 47535, null, null, 'Primeiro'],
    7: [null, 47536, 47565],
    21: ['Alerta vermelho: subida mínima face ao ciclo anterior (€)', 15],
    23: ['Meta de taxa de poupança (% das receitas)', 0.25],
    30: ['Ciclo', 'Banco Azul: saldo inicial', 'Banco Azul: movimentos', 'Banco Azul: saldo final calculado', 'Banco Azul: saldo final (extrato)'],
    31: [null, 10, null, null, 827.2],
    32: [null, null, null, null, 1822.2],
  },
  Poupança: {
    43: ['Conta', 'Saldo (€)', 'Data'],
    44: ['Mealheiro', 500.5, 47540],
    45: ['Total'],
  },
  Investimentos: {
    7: ['Categoria nos movimentos', 'Mercearia'],
    9: ['Aporte planeado por ciclo (€)', 25],
    13: ['Valor de mercado atual (€) e data', 110, 47540],
    14: ['Rentabilidade indicada (%)', 0.1],
    32: ['TOTAL DOS DOIS PLANOS'],
  },
})
