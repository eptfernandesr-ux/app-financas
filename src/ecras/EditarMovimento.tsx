import { useState } from 'react'
import { apagarMovimento, editarMovimento, podeApagar, type Movimento } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { TIPOS, type Tipo } from '../calculo/tipos.ts'
import { chaveParaRegra } from '../importacao/regras.ts'
import { comSinal, dataCurta, OpcoesCategoria } from './comum.tsx'
import { focarAoAparecer, useJanela } from './foco.ts'

export function EditarMovimento({ movimento: m, dados, fechar }: { movimento: Movimento; dados: Dados; fechar: () => void }) {
  const janela = useJanela()
  const [categoria, setCategoria] = useState(m.categoria ?? '')
  const [tipo, setTipo] = useState<Tipo | ''>(m.tipoManual ?? '')
  const [nota, setNota] = useState(m.nota)
  const [aPerguntar, setAPerguntar] = useState(false)
  const [aApagar, setAApagar] = useState(false)
  const [erro, setErro] = useState('')

  const chave = chaveParaRegra(m)
  const tipoDaCategoria = dados.categorias.find((c) => c.nome === categoria)?.tipo
  const mudouCategoria = categoria !== '' && categoria !== m.categoria

  async function guardar(futuros: boolean) {
    try {
      await editarMovimento(
        m.id,
        { categoria: categoria || null, tipoManual: tipo || null, nota },
        futuros && chave !== null
          ? { ...chave, categoria, sentido: m.valor < 0 ? 'saida' : 'entrada', valorMin: null, valorMax: null }
          : null,
      )
      fechar()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não consegui guardar.')
    }
  }

  const apagar = () => apagarMovimento(m.id).then(fechar, (e: unknown) => setErro(e instanceof Error ? e.message : 'Não consegui apagar.'))

  return (
    <dialog ref={janela} aria-labelledby="titulo-editar" onClose={fechar}>
      <h2 id="titulo-editar">{m.descricao}</h2>
      <p><strong>{comSinal(m.valor)}</strong> · {dataCurta(m.data)} · {m.conta}</p>
      {m.descricaoOriginal && m.descricaoOriginal !== m.descricao && <p className="legenda">No extrato: {m.descricaoOriginal}</p>}
      {erro && <p className="aviso" role="alert">{erro}</p>}

      {aPerguntar ? (
        <>
          <p ref={focarAoAparecer}>Mudar a categoria para <strong>{categoria}</strong> em quais?</p>
          <div className="acoes coluna">
            <button type="button" className="botao" onClick={() => guardar(false)}>Só este</button>
            {chave !== null ? (
              <>
                <button type="button" className="botao" onClick={() => guardar(true)}>Este e os futuros iguais</button>
                <p className="legenda">
                  Futuros iguais são {m.valor < 0 ? 'os pagamentos' : 'as entradas'} com "{chave.texto}" na descrição. Os que já estão na app não mudam.
                </p>
              </>
            ) : (
              <p className="legenda">Esta descrição é comum a movimentos diferentes, por isso não dá para criar uma regra segura para os futuros.</p>
            )}
            <button type="button" className="botao secundario" onClick={() => setAPerguntar(false)}>Voltar</button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (mudouCategoria) setAPerguntar(true); else void guardar(false) }}>
          <div className="campos">
            <label className="largo">
              <span>Categoria</span>
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                <option value="">Por classificar</option>
                <OpcoesCategoria categorias={dados.categorias} />
              </select>
            </label>
            <label className="largo">
              <span>Tipo, só neste movimento</span>
              <select value={tipo} onChange={(e) => setTipo(e.target.value as Tipo | '')}>
                <option value="">{tipoDaCategoria ? `O da categoria (${tipoDaCategoria})` : 'O da categoria'}</option>
                {TIPOS.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className="largo">
              <span>Nota</span>
              <textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} />
            </label>
          </div>
          <div className="acoes">
            <button type="submit" className="botao">Guardar</button>
            <button type="button" className="botao secundario" onClick={fechar}>Cancelar</button>
            {podeApagar(m) && !aApagar && <button type="button" className="botao secundario" onClick={() => setAApagar(true)}>Apagar</button>}
          </div>
          {aApagar && (
            <div className="aviso" ref={focarAoAparecer}>
              <p>Apagar este movimento? Não dá para recuperar.</p>
              <div className="acoes">
                <button type="button" className="botao perigo" onClick={apagar}>Apagar</button>
                <button type="button" className="botao secundario" onClick={() => setAApagar(false)}>Manter</button>
              </div>
            </div>
          )}
        </form>
      )}
    </dialog>
  )
}
