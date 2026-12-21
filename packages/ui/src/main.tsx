import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import './index.css'
import { RouterProvider } from '@tanstack/react-router'
import { router } from './routes'
import { DashboardAuthGate } from './DashboardAuth'
import { preference } from './workspace'

const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
  ? 'dark'
  : 'light'
document.documentElement.classList.toggle('dark', preference('theme', systemTheme) === 'dark')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <DashboardAuthGate>
        <RouterProvider router={router} />
      </DashboardAuthGate>
    </TooltipProvider>
  </StrictMode>,
)
