import { atualizar, eIOS, instalar, useInstalacao } from '../instalacao.ts'

export function AvisoVersaoNova() {
  const { nova } = useInstalacao()
  if (!nova) return null
  return (
    <div className="aviso" role="status">
      Há uma versão nova da app. Os teus dados ficam como estão.
      <div className="acoes"><button type="button" className="botao" onClick={atualizar}>Atualizar</button></div>
    </div>
  )
}

export function Instalar() {
  const { pronta, pedido, instalada } = useInstalacao()
  return (
    <section className="cartao">
      <h2>{instalada ? 'App instalada' : 'Instalar a app'}</h2>
      {!instalada && (pedido ? (
        <>
          <p>Fica com um ícone próprio e abre sem a barra do browser.</p>
          <div className="acoes"><button type="button" className="botao" onClick={() => void instalar()}>Instalar</button></div>
        </>
      ) : eIOS() ? (
        <>
          <ol>
            <li>Abre esta página no Safari.</li>
            <li>Toca em Partilhar (o quadrado com a seta para cima).</li>
            <li>Escolhe “Adicionar ao ecrã principal”.</li>
            <li>Abre a app pelo ícone novo.</li>
          </ol>
          <p className="aviso">No iPhone, a app instalada não vê os dados do Safari. Instala primeiro e só depois restaura a tua cópia, já dentro da app.</p>
        </>
      ) : (
        <ol>
          <li>No telemóvel Android, abre esta página no Chrome.</li>
          <li>Toca no menu ⋮, no canto de cima.</li>
          <li>Escolhe “Adicionar ao ecrã principal” ou “Instalar app”.</li>
        </ol>
      ))}
      <p role="status" className={pronta ? 'certo seguinte' : 'legenda seguinte'}>
        {pronta ? '✓ Pronta para usar sem internet neste dispositivo.' : 'Ainda não está pronta para usar sem internet neste dispositivo.'}
      </p>
    </section>
  )
}
