import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { GlobalStatus } from './components/ui/States'
import { ToastProvider } from './components/ui/Toast'
import { ApiError, isNetworkError } from './lib/api'
import { initConnectivity, markServerDown, markServerUp } from './lib/connectivity'
import { ThemeProvider } from './lib/theme'
import './index.css'

const qc = new QueryClient({
  // A network failure should surface (and retry) rather than silently pause, so queries and
  // mutations both use networkMode "always"; the connection pill and ErrorState explain it.
  queryCache: new QueryCache({
    onError: (e) => { if (isNetworkError(e)) markServerDown() },
    onSuccess: () => markServerUp(),
  }),
  mutationCache: new MutationCache({ onError: (e) => { if (isNetworkError(e)) markServerDown() } }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      networkMode: 'always',
      retry: (n, e) => n < (isNetworkError(e) ? 2 : e instanceof ApiError && e.status < 500 ? 0 : 1),
      retryDelay: (n) => Math.min(1000 * 2 ** n, 6000),
    },
    mutations: { networkMode: 'always' },
  },
})
initConnectivity(() => { void qc.refetchQueries({ type: 'active' }) })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <BrowserRouter>
            <GlobalStatus />
            <App />
          </BrowserRouter>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
