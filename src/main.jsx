import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { I18nProvider } from './i18n.jsx'
import { UIHost } from './components/ui/index.jsx'
import { TerminalPaymentHost } from './components/TerminalPayment.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <I18nProvider>
      <App />
      <UIHost />
      <TerminalPaymentHost />
    </I18nProvider>
  </StrictMode>,
)
