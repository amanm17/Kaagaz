import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/newsreader/opsz.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/motion.css'
import './styles/eink-auto.css'
import './styles/eink.css'
import App from './App.jsx'
import { markDesktop } from './lib/desktop'

markDesktop()

// e-ink mode is set before the first paint so the screen never flashes walnut
try {
  const m = new URLSearchParams(location.search).get('eink') || localStorage.getItem('kz-eink')
  if (m === 'mono' || m === 'color') document.documentElement.dataset.eink = m
  if (localStorage.getItem('kz-eink-dark') === '1') document.documentElement.dataset.einkDark = '1'
} catch { /* storage blocked */ }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
