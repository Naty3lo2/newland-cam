import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { brand } from './config/brand'
import { activeAppName } from './config/environment'
import { applyPreviewDocumentTitles } from './lib/previewChrome'
import { captureRedirectResult } from './lib/auth'
import './index.css'

const { colors } = brand
const root = document.documentElement
root.style.setProperty('--nc-bg', colors.background)
root.style.setProperty('--nc-deep', colors.backgroundDeep)
root.style.setProperty('--nc-card', colors.card)
root.style.setProperty('--nc-card-2', colors.cardRaised)
root.style.setProperty('--nc-line', colors.line)
root.style.setProperty('--nc-text', colors.text)
root.style.setProperty('--nc-muted', colors.muted)
root.style.setProperty('--nc-sage', colors.sage)
root.style.setProperty('--nc-gold', colors.gold)
root.style.setProperty('--nc-gold-ink', colors.goldInk)
root.style.setProperty('--nc-danger', colors.danger)
root.style.setProperty('--nc-ok', colors.ok)
root.style.setProperty('--nc-warn', colors.warning)
document.body.style.background = colors.backgroundDeep
document.body.style.color = colors.text

captureRedirectResult()

if (import.meta.env.VITE_APP_ENV === 'preview') {
  applyPreviewDocumentTitles(document, activeAppName())
  void import('./lib/faultInjection').then((mod) => {
    mod.registerPreviewFaults()
  })
}

if ('serviceWorker' in navigator) {
  let hadController = Boolean(navigator.serviceWorker.controller)
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true
      return
    }
    window.location.reload()
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
