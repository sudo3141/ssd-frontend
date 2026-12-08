import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import AuthEntryCard, { type AuthMode } from '../components/auth/AuthEntryCard'
import { sanitizeReturnToPath } from '../lib/return-to'

interface AuthSearch {
  mode: AuthMode
  redirect?: string
}

export const Route = createFileRoute('/auth')({
  validateSearch: (search: Record<string, unknown>): AuthSearch => {
    const mode: AuthMode = search.mode === 'register' ? 'register' : 'login'
    const redirect =
      typeof search.redirect === 'string' ? search.redirect : undefined

    return { mode, redirect }
  },
  component: AuthRoute,
})

function AuthRoute() {
  const navigate = useNavigate()
  const { isAuthenticated, isLoading } = useAuth()
  const search = Route.useSearch()
  const [authMode, setAuthMode] = useState<AuthMode>(search.mode)
  const returnTo = sanitizeReturnToPath(search.redirect, '/projects')

  useEffect(() => {
    setAuthMode(search.mode)
  }, [search.mode])

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      // `href` accepts the full path + query string kept in `redirect`.
      void navigate({ href: returnTo, replace: true })
    }
  }, [isAuthenticated, isLoading, navigate, returnTo])

  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 py-12">
      <section className="relative mx-auto w-full max-w-[560px] rounded-2xl border border-[color-mix(in_oklab,var(--line)_78%,var(--lagoon)_22%)] bg-[linear-gradient(165deg,var(--surface-strong),var(--surface))] p-[1.15rem] shadow-[inset_0_1px_0_var(--inset-glint),0_24px_45px_rgba(10,25,31,0.28)]">
        <p className="mb-2 text-[0.69rem] font-bold uppercase tracking-[0.16em] text-[var(--kicker)]">CodeRoom Access</p>
        <h1 className="mb-3 text-3xl font-bold text-[var(--sea-ink)]">
          Sign in to continue to your projects
        </h1>
        <p className="mb-5 text-sm leading-7 text-[var(--sea-ink-soft)]">
          Log in with your CodeRoom account, or create one. After
          authentication, you will land on your projects hub.
        </p>

        {isLoading ? (
          <p className="text-sm text-[var(--sea-ink-soft)]">Checking your session...</p>
        ) : (
          <AuthEntryCard
            title="Continue to Projects"
            mode={authMode}
            onModeChange={setAuthMode}
          />
        )}
      </section>
    </main>
  )
}
