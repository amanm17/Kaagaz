import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/newsreader/opsz.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/motion.css'
import App from './App.jsx'
import { markDesktop } from './lib/desktop'

markDesktop()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
