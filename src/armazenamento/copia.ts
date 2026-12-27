import { bd, validarMovimento, type BaseDeDados, type Movimento } from './bd.ts'

/** Cópia de tudo o que está na app. O ficheiro sai do browser só quando o utilizador o guarda. */
export interface Copia {
  formato: 'financas'
  versao: 1
  /** Data e hora em ISO. */
  criadaEm: string
  tabelas: Record<string, unknown[]>
}

const ITERACOES = 600_000
const MARCA = new TextEncoder().encode('FINANCAS-CIFRADA-1\n')
const TAMANHO_SAL = 16
const TAMANHO_IV = 12

/** A data da última cópia é deste dispositivo, por isso não vai no ficheiro. */
const daCopia = (linha: unknown) => (linha as { chave?: string }).chave !== 'ultimaCopia'

export async function criarCopia(base: BaseDeDados = bd): Promise<Copia> {
  return base.transaction('r', base.tables, async () => {
    const tabelas: Copia['tabelas'] = {}
    for (const t of base.tables) tabelas[t.name] = (await t.toArray()).filter(daCopia)
    return { formato: 'financas', versao: 1, criadaEm: new Date().toISOString(), tabelas }
  })
}

async function chave(palavra: string, sal: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  // A mesma palavra escrita em teclados diferentes tem de dar a mesma chave.
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(palavra.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sal, iterations: ITERACOES }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/** Com palavra-passe o ficheiro fica encriptado; sem ela é texto que qualquer pessoa pode ler. */
export async function escreverCopia(copia: Copia, palavra = ''): Promise<Uint8Array<ArrayBuffer>> {
  const texto = new TextEncoder().encode(JSON.stringify(copia))
  if (!palavra) return texto
  const sal = crypto.getRandomValues(new Uint8Array(TAMANHO_SAL))
  const iv = crypto.getRandomValues(new Uint8Array(TAMANHO_IV))
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: MARCA }, await chave(palavra, sal), texto))
  const tudo = new Uint8Array(MARCA.length + sal.length + iv.length + cifrado.length)
  tudo.set(MARCA)
  tudo.set(sal, MARCA.length)
  tudo.set(iv, MARCA.length + sal.length)
  tudo.set(cifrado, MARCA.length + sal.length + iv.length)
  return tudo
}

export const estaCifrada = (bytes: Uint8Array) => MARCA.every((b, i) => bytes[i] === b)

export async function lerCopia(bytes: Uint8Array<ArrayBuffer>, palavra = '', base: BaseDeDados = bd): Promise<Copia> {
  let texto: BufferSource = bytes
  if (estaCifrada(bytes)) {
    const sal = bytes.slice(MARCA.length, MARCA.length + TAMANHO_SAL)
    const inicio = MARCA.length + TAMANHO_SAL + TAMANHO_IV
    const iv = bytes.slice(MARCA.length + TAMANHO_SAL, inicio)
    try {
      texto = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: MARCA }, await chave(palavra, sal), bytes.slice(inicio))
    } catch {
      throw new Error('A palavra-passe não está certa, ou o ficheiro está estragado.')
    }
  }
  let copia: Partial<Copia> | null
  try {
    copia = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(texto)) as Partial<Copia> | null
  } catch {
    throw new Error('Este ficheiro não é uma cópia de segurança da app, ou está estragado.')
  }
  conferir(copia, base)
  return copia
}

/** Recusa tudo o que não se possa repor sem falhas, antes de tocar nos dados atuais. */
function conferir(c: Partial<Copia> | null, base: BaseDeDados): asserts c is Copia {
  if (c?.formato !== 'financas' || !c.tabelas || typeof c.criadaEm !== 'string' || Number.isNaN(Date.parse(c.criadaEm))) {
    throw new Error('Este ficheiro não é uma cópia de segurança da app.')
  }
  const conhecidas = new Set(base.tables.map((t) => t.name))
  if (c.versao !== 1 || Object.keys(c.tabelas).some((t) => !conhecidas.has(t))) {
    throw new Error('Esta cópia foi feita por uma versão mais recente da app. Atualiza a app primeiro.')
  }
  if (Object.values(c.tabelas).some((t) => !Array.isArray(t))) throw new Error('Esta cópia está incompleta.')
  const movimentos = (c.tabelas.movimentos ?? []) as Movimento[]
  if (movimentos.length === 0) throw new Error('Esta cópia não tem movimentos.')
  movimentos.forEach(validarMovimento)
  const categorias = new Set((c.tabelas.categorias ?? []).map((x) => (x as { nome: string }).nome))
  if (movimentos.some((m) => m.categoria !== null && !categorias.has(m.categoria))) throw new Error('Esta cópia está incompleta: faltam categorias.')
}

/** Substitui tudo o que está na app. Se alguma coisa falhar, fica tudo como estava. */
export async function restaurarCopia(copia: Copia, base: BaseDeDados = bd): Promise<void> {
  await base.transaction('rw', base.tables, async () => {
    for (const t of base.tables) {
      await t.clear()
      await t.bulkAdd(copia.tabelas[t.name] ?? [])
    }
    await base.definicoes.put({ chave: 'ultimaCopia', valor: copia.criadaEm })
  })
}

export const DIAS_ENTRE_COPIAS = 30
/** Dias desde a última cópia; `null` se nunca houve. */
export const diasDesdeCopia = (ultima: string | null, agora: number) => (ultima === null ? null : Math.floor((agora - Date.parse(ultima)) / 86_400_000))
