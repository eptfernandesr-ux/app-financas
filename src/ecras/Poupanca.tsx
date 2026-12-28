import { useMemo, useState } from 'react'
import { guardarPlanoInvestimento, guardarSaldoPoupanca } from '../armazenamento/bd.ts'
import type { Dados } from '../armazenamento/useDados.ts'
import { fundoEmergencia, mediaCiclosCompletos } from '../calculo/analise.ts'
import { emCurso } from '../calculo/ciclos.ts'
import { formatarPercentagem, formatarValor, lerPercentagem, lerValor, textoPercentagem, textoValor } from '../calculo/dinheiro.ts'
import { dataValida } from '../calculo/datas.ts'
import { montarPainel, type LinhaCiclo } from '../calculo/painel.ts'
import { contasPoupanca, resumirPlano, transferenciasBpiRevolut, type ContaPoupanca, type Plano } from '../calculo/poupanca.ts'
import type { Ciclo, Centimos } from '../calculo/tipos.ts'
import { Barra, CampoTexto, comSinal, dataCurta, hojeISO, JanelaFormulario } from './comum.tsx'

const meses = (n: number) => `${n.toFixed(1).replace('.', ',')} meses`

export function Poupanca({ dados }: { dados: Dados }) {
  const porCiclo = useMemo(() => montarPainel(dados, { modo: 'todos' }).porCiclo, [dados])
  const contas = contasPoupanca(dados.poupancas)
  const abertas = contas.filter((c) => c.atual.saldo !== 0)
  const vazias = contas.filter((c) => c.atual.saldo === 0)
  const total = contas.reduce((s, c) => s + c.atual.saldo, 0)
  const transferencias = transferenciasBpiRevolut(dados.movimentos, dados.categorias, dados.ciclos)
  return (
    <>
      <h1>Poupança e investimentos</h1>
      <h2>Poupança</h2>
      {contas.length === 0 && <p>Ainda não há contas de poupança na app.</p>}
      <div className="cartoes">{abertas.map((c) => <Conta key={c.conta} c={c} />)}</div>
      {vazias.length > 0 && (
        <details>
          <summary>Contas sem saldo ({vazias.length})</summary>
          <div className="cartoes">{vazias.map((c) => <Conta key={c.conta} c={c} />)}</div>
        </details>
      )}
      <div className="grelha seguinte">
        <Fundo dados={dados} porCiclo={porCiclo} total={total} />
        <section className="cartao">
          <h2>Do BPI para o Revolut</h2>
          {transferencias.media === null ? <p>Ainda não há ciclos completos.</p> : (
            <>
              <strong className="grande">{formatarValor(transferencias.media)}</strong>
              <p className="legenda">média por ciclo {transferencias.ultimos.length < 3 ? `de ${transferencias.ultimos.length} ciclos completos` : 'dos últimos 3 ciclos completos'}</p>
              <PorCiclo linhas={transferencias.ultimos} bloco="neutro" />
            </>
          )}
        </section>
      </div>
      <h2>Investimentos (XTB)</h2>
      <Investimentos dados={dados} porCiclo={porCiclo} />
    </>
  )
}

function PorCiclo({ linhas, bloco, planeado }: { linhas: { ciclo: Ciclo; valor: Centimos }[]; bloco: string; planeado?: Centimos | null }) {
  const maximo = Math.max(0, ...linhas.map((l) => l.valor))
  return (
    <>
      <ul className="barras">
        {linhas.map(({ ciclo, valor }) => (
          <li key={ciclo.etiqueta}>
            <span>{ciclo.etiqueta}{emCurso(ciclo) && '*'}</span>
            <Barra valor={valor} maximo={maximo} bloco={bloco} />
            <b>{formatarValor(valor)}{planeado ? (valor >= planeado ? ' ✓' : ' –') : ''}</b>
          </li>
        ))}
      </ul>
      {linhas.some((l) => emCurso(l.ciclo)) && <p className="legenda">* em curso, valor parcial</p>}
    </>
  )
}

function Conta({ c }: { c: ContaPoupanca }) {
  const [aEditar, setAEditar] = useState(false)
  return (
    <section className="cartao categoria poupanca">
      <h2>{c.conta}</h2>
      <strong>{formatarValor(c.atual.saldo)}</strong>
      <small>{c.atual.data ? `a ${dataCurta(c.atual.data)}` : 'sem data'}</small>
      <div className="acoes"><button type="button" className="botao secundario" aria-label={`Atualizar saldo de ${c.conta}`} onClick={() => setAEditar(true)}>Atualizar saldo</button></div>
      {c.historico.length > 1 && (
        <details>
          <summary>Histórico ({c.historico.length})</summary>
          <dl>{c.historico.map((r) => <div key={r.data}><dt>{r.data ? dataCurta(r.data) : 'Sem data'}</dt><dd>{formatarValor(r.saldo)}</dd></div>)}</dl>
        </details>
      )}
      {aEditar && <EditarSaldo c={c} fechar={() => setAEditar(false)} />}
    </section>
  )
}

function EditarSaldo({ c, fechar }: { c: ContaPoupanca; fechar: () => void }) {
  const [saldo, setSaldo] = useState('')
  const [data, setData] = useState(hojeISO)
  const guardar = () => {
    const v = lerValor(saldo)
    if (v === null) return { campo: 'saldo', texto: 'Escreve o saldo, por exemplo 1250,00.' }
    if (!dataValida(data) || data > hojeISO()) return { campo: 'data', texto: 'Escolhe uma data até hoje.' }
    return guardarSaldoPoupanca(c.conta, data, v)
  }
  return (
    <JanelaFormulario titulo={c.conta} fechar={fechar} guardar={guardar}>
      <p>Saldo atual na app: {formatarValor(c.atual.saldo)}{c.atual.data && ` a ${dataCurta(c.atual.data)}`}. O anterior fica no histórico.</p>
      <div className="campos">
        <CampoTexto nome="Novo saldo (€)" campo="saldo" valor={saldo} mudar={setSaldo} numero />
        <label><span>Data</span><input type="date" name="data" value={data} max={hojeISO()} onChange={(e) => setData(e.target.value)} /></label>
      </div>
    </JanelaFormulario>
  )
}

function Fundo({ dados, porCiclo, total }: { dados: Dados; porCiclo: LinhaCiclo[]; total: Centimos }) {
  const resumos = new Map(porCiclo.map((l) => [l.ciclo.etiqueta, l.resumo]))
  const media = mediaCiclosCompletos(dados.ciclos, resumos, (r) => r.necessidades)
  const completos = dados.ciclos.filter((c) => !emCurso(c)).length
  const alvoMeses = dados.metas.mesesFundoEmergencia
  if (media === null || media <= 0) return <section className="cartao"><h2>Fundo de emergência</h2><p>Falta pelo menos um ciclo completo com despesas para calcular o alvo.</p></section>
  const f = fundoEmergencia(media, total, alvoMeses)
  return (
    <section className="cartao">
      <h2>Fundo de emergência</h2>
      <strong className="grande">{formatarValor(f.atual)}</strong>
      <span className="medidor" aria-hidden="true"><span className="poupanca" style={{ width: `${f.alvo > 0 ? Math.max(0, Math.min(100, (f.atual / f.alvo) * 100)) : 100}%` }} /></span>
      <dl>
        <div><dt>Alvo ({textoValor(Math.round(alvoMeses * 100)).replace(/,00$/, '')} meses)</dt><dd>{formatarValor(f.alvo)}</dd></div>
        <div><dt>Cobre</dt><dd>{f.mesesCobertos === null ? '–' : meses(f.mesesCobertos)}</dd></div>
        {f.falta > 0 ? <div><dt>Falta</dt><dd>{formatarValor(f.falta)}</dd></div> : <div><dt>Acima do alvo</dt><dd>✓ {formatarValor(f.atual - f.alvo)}</dd></div>}
      </dl>
      <p className="legenda">Um mês são {formatarValor(media)}: a média das despesas fixas e essenciais de {completos === 1 ? '1 ciclo completo' : `${completos} ciclos completos`}. Só conta a poupança, não o investimento.</p>
    </section>
  )
}

function Investimentos({ dados, porCiclo }: { dados: Dados; porCiclo: LinhaCiclo[] }) {
  const planos = dados.planos.map((p) => ({ p, r: resumirPlano(p, porCiclo, dados.movimentos) }))
  if (planos.length === 0) return <p>Não há planos de investimento na app.</p>
  const completo = planos.every(({ p, r }) => p.valorMercado !== null && r.investido !== null)
  const valor = planos.reduce((s, { p }) => s + (p.valorMercado ?? 0), 0)
  const investido = planos.reduce((s, { r }) => s + (r.investido ?? 0), 0)
  return (
    <div className="grelha">
      {planos.map(({ p, r }) => <CartaoPlano key={p.categoria} p={p} r={r} />)}
      {planos.length > 1 && completo && (
        <section className="cartao">
          <h2>Os {planos.length === 2 ? 'dois' : planos.length} planos</h2>
          <dl>
            <div><dt>Valor de mercado</dt><dd>{formatarValor(valor)}</dd></div>
            <div><dt>Total investido</dt><dd>{formatarValor(investido)}</dd></div>
            <div><dt>Ganho ou perda</dt><dd>{comSinal(valor - investido)}</dd></div>
            <div><dt>Rentabilidade</dt><dd>{investido > 0 ? formatarPercentagem((valor - investido) / investido) : '–'}</dd></div>
          </dl>
        </section>
      )}
    </div>
  )
}

function CartaoPlano({ p, r }: { p: Plano; r: ReturnType<typeof resumirPlano> }) {
  const [aEditar, setAEditar] = useState(false)
  return (
    <section className="cartao">
      <h2>{p.categoria}</h2>
      <strong className="grande">{p.valorMercado === null ? '–' : formatarValor(p.valorMercado)}</strong>
      <p className="legenda">valor de mercado{p.data ? ` a ${dataCurta(p.data)}` : ''}</p>
      {r.depoisDoValor > 0 && <p className="legenda">Depois dessa data entraram mais {formatarValor(r.depoisDoValor)}, que ainda não estão neste valor.</p>}
      <dl>
        <div><dt>Rentabilidade</dt><dd>{formatarPercentagem(p.rentabilidade)}</dd></div>
        <div><dt>Total investido</dt><dd>{r.investido === null ? '–' : formatarValor(r.investido)}</dd></div>
        <div><dt>Ganho ou perda</dt><dd>{r.maisValia === null ? '–' : comSinal(r.maisValia)}</dd></div>
        <div><dt>Plano por ciclo</dt><dd>{p.aporteMensal === null ? 'por definir' : formatarValor(p.aporteMensal)}</dd></div>
      </dl>
      <h3>Entradas por ciclo</h3>
      <PorCiclo linhas={r.aportes} bloco="poupanca" planeado={p.aporteMensal} />
      <p className="legenda">{formatarValor(r.totalAportado)} nos ciclos da app.{p.aporteMensal !== null && ' ✓ cumpriu o plano · – ficou abaixo.'}</p>
      <div className="acoes"><button type="button" className="botao secundario" aria-label={`Atualizar ${p.categoria}`} onClick={() => setAEditar(true)}>Atualizar</button></div>
      {aEditar && <EditarPlano p={p} fechar={() => setAEditar(false)} />}
    </section>
  )
}

function EditarPlano({ p, fechar }: { p: Plano; fechar: () => void }) {
  const inicial = { valor: textoValor(p.valorMercado), rent: textoPercentagem(p.rentabilidade), aporte: textoValor(p.aporteMensal) }
  const [valor, setValor] = useState(inicial.valor)
  const [rent, setRent] = useState(inicial.rent)
  const [aporte, setAporte] = useState(inicial.aporte)
  const [data, setData] = useState(p.data ?? hojeISO())
  const guardar = () => {
    // Um campo em que não mexeste fica com o valor exato que já tinha.
    const ler = (texto: string, antes: string, atual: number | null, f: (t: string) => number | null) => (texto === antes ? atual : texto.trim() ? f(texto) ?? undefined : null)
    const novo = { valorMercado: ler(valor, inicial.valor, p.valorMercado, lerValor), rentabilidade: ler(rent, inicial.rent, p.rentabilidade, lerPercentagem), aporteMensal: ler(aporte, inicial.aporte, p.aporteMensal, lerValor) }
    if (novo.valorMercado === undefined || novo.aporteMensal === undefined) {
      return { campo: novo.valorMercado === undefined ? 'valor' : 'aporte', texto: 'Escreve os valores assim: 1250,00.' }
    }
    if (novo.rentabilidade === undefined) return { campo: 'rentabilidade', texto: 'Escreve a rentabilidade assim: 13,5 ou −7,1.' }
    if (novo.valorMercado !== null && (!dataValida(data) || data > hojeISO())) return { campo: 'data', texto: 'Escolhe uma data até hoje.' }
    return guardarPlanoInvestimento({ categoria: p.categoria, valorMercado: novo.valorMercado, rentabilidade: novo.rentabilidade, aporteMensal: novo.aporteMensal, data: novo.valorMercado === null ? null : data })
  }
  return (
    <JanelaFormulario titulo={p.categoria} fechar={fechar} guardar={guardar}>
      <p>Copia da XTB o valor de mercado e a rentabilidade do mesmo dia.</p>
      <div className="campos">
        <CampoTexto nome="Valor de mercado (€)" campo="valor" valor={valor} mudar={(v) => { setValor(v); if (data === p.data) setData(hojeISO()) }} numero />
        <CampoTexto nome="Rentabilidade (%)" campo="rentabilidade" valor={rent} mudar={setRent} exemplo="13,5 ou −7,1" />
        <label><span>Data do valor</span><input type="date" name="data" value={data} max={hojeISO()} onChange={(e) => setData(e.target.value)} /></label>
        <CampoTexto nome="Plano por ciclo (€)" campo="aporte" valor={aporte} mudar={setAporte} numero />
      </div>
    </JanelaFormulario>
  )
}
