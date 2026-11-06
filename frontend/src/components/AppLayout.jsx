import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { m } from 'framer-motion'
import Navbar from './Navbar'
import BottomNav from './BottomNav'
import PageLoader from './PageLoader'
import CommandPalette from './CommandPalette'
import { DADOS_LIMPOS } from './LimparDadosModal'

// Casca das páginas logadas: a navbar (e a barra inferior no celular) ficam montadas entre
// uma rota e outra — só o conteúdo troca, com uma transição de entrada. O Suspense fica
// aqui dentro pra que, enquanto o chunk da página carrega, a navegação continue na tela.
export default function AppLayout() {
  const location = useLocation()
  // Cada página guarda os próprios dados: depois de "Limpar dados" (aberto pela navbar),
  // remontar a página aberta é o que faz ela buscar tudo de novo.
  const [limpezas, setLimpezas] = useState(0)

  useEffect(() => {
    const aoLimpar = () => setLimpezas(n => n + 1)
    window.addEventListener(DADOS_LIMPOS, aoLimpar)
    return () => window.removeEventListener(DADOS_LIMPOS, aoLimpar)
  }, [])

  return (
    <div className="app-layout">
      <Navbar />
      <m.main
        key={`${location.pathname}:${limpezas}`}
        className="main-content"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
        <Suspense fallback={<PageLoader />}>
          <Outlet />
        </Suspense>
      </m.main>
      <BottomNav />
      <CommandPalette />
    </div>
  )
}
