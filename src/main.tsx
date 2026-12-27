import '@fontsource-variable/dm-sans'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Historico } from './ecras/Historico.tsx'
import './estilos.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Historico />
  </StrictMode>,
)
