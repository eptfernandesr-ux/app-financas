/** Dinheiro: sempre cêntimos inteiros. */
export type Centimos = number

/** Data `AAAA-MM-DD`, sem fuso horário. Ordena-se como texto. */
export type DataISO = string

export const TIPOS = [
  'Receita',
  'Fixa',
  'Essencial variável',
  'Discricionária',
  'Pontual (casa)',
  'Poupança/Invest.',
  'Interno',
  'Neutro',
] as const
export type Tipo = (typeof TIPOS)[number]

/** Ciclo de ordenado. Sem `fim` = em curso. */
export interface Ciclo {
  etiqueta: string
  inicio: DataISO
  fim: DataISO | null
  /** Texto livre, por exemplo sobre o cartão de alimentação. Não entra nas contas. */
  nota?: string
}

export interface Categoria {
  nome: string
  tipo: Tipo
}

/** O mínimo que os cálculos precisam de saber sobre um movimento. */
export interface MovimentoCalculo {
  data: DataISO
  conta: string
  valor: Centimos
  /** `null` = por classificar. */
  categoria: string | null
  /** Tipo escolhido só para este movimento; ganha ao da categoria. */
  tipoManual?: Tipo | null
}

export interface Metas {
  /** Frações: 0.2 = 20%. */
  taxaPoupanca: number
  necessidades: number
  despesas: number
  alertaMinimo: Centimos
  alertaPercentagem: number
  mesesFundoEmergencia: number
}

export const METAS_INICIAIS: Metas = {
  taxaPoupanca: 0.2,
  necessidades: 0.5,
  despesas: 0.3,
  alertaMinimo: 1000,
  alertaPercentagem: 0.1,
  mesesFundoEmergencia: 6,
}
