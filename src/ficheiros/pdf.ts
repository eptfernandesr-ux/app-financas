/** Um bocado de texto do PDF e a sua distância à margem esquerda. */
export interface Pedaco {
  x: number
  texto: string
}

/**
 * Lê o texto de um PDF no próprio dispositivo, linha a linha e de cima para baixo.
 * A biblioteca só é carregada quando é precisa. A versão "legacy" funciona em telemóveis mais antigos.
 */
export async function lerPdf(ficheiro: Uint8Array): Promise<Pedaco[][]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  if (typeof window !== 'undefined') {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
  }
  // Uma cópia, porque a biblioteca fica com os bytes que recebe.
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(ficheiro), disableFontFace: true, verbosity: 0 })
  try {
    const pdf = await tarefa.promise
    const linhas: Pedaco[][] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent()
      const pagina = new Map<number, Pedaco[]>()
      for (const i of items) {
        if (!('str' in i) || !i.str.trim()) continue
        const y = Math.round(i.transform[5] as number)
        if (!pagina.has(y)) pagina.set(y, [])
        pagina.get(y)!.push({ x: i.transform[4] as number, texto: i.str.trim() })
      }
      for (const [, linha] of [...pagina].sort(([a], [b]) => b - a)) linhas.push(linha.sort((a, b) => a.x - b.x))
    }
    return linhas
  } finally {
    await tarefa.destroy()
  }
}
