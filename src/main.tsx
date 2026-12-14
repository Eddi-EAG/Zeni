import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/martian-mono/400.css'
import '@fontsource/martian-mono/600.css'
import '@fontsource/martian-mono/700.css'
import './styles.css'
import App from './App'

// après une mise à jour du site, un morceau de l'ancienne version (ex. lecteur PDF) peut avoir disparu :
// on recharge la page une fois pour prendre la nouvelle version au lieu d'afficher une erreur
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault()
  const k = 'zeni.reloadAt'
  if (Date.now() - Number(sessionStorage.getItem(k) ?? 0) > 10_000) {
    sessionStorage.setItem(k, String(Date.now()))
    location.reload()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
