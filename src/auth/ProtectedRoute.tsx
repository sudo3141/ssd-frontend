import { useNavigate } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { useAuth } from './AuthProvider'
import { getUserRoles, hasRequiredRoles } from '../lib/auth-claims'
import { getCurrentReturnTo } from '../lib/return-to'

interface ProtectedRouteProps {
  children: ReactNode
  requiredRoles?: string[]
  match?: 'all' | 'any'
}

const panelClassName =
  'rounded-2xl border border-[var(--line)] bg-[linear-gradient(165deg,var(--surface-strong),var(--surface))] p-6 text-sm text-[var(--sea-ink-soft)] shadow-[inset_0_1px_0_var(--inset-glint),0_22px_44px_rgba(30,90,72,0.1),0_6px_18px_rgba(23,58,64,0.08)] backdrop-blur-[4px]'

function UnauthorizedMessage({ requiredRoles }: { requiredRoles: string[] }) {
  return (
    <div className={panelClassName}>
      You are signed in, but you do not have access to this page.
      {requiredRoles.length > 0 ? (
        <div className="mt-3 text-xs uppercase tracking-[0.12em] text-[var(--kicker)]">
          Required roles: {requiredRoles.join(', ')}
        </div>
      ) : null}
    </div>
  )
}

export default function ProtectedRoute({
  children,
  requiredRoles = [],
  match = 'all',
}: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, user } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    if (isLoading || isAuthenticated) {
      return
    }

    void navigate({
      to: '/auth',
      search: { mode: 'login', redirect: getCurrentReturnTo('/projects') },
      replace: true,
    })
  }, [isAuthenticated, isLoading, navigate])

  if (isLoading) {
    return <div className={panelClassName}>Checking your session...</div>
  }

  if (!isAuthenticated) {
    return <div className={panelClassName}>Redirecting you to the login page...</div>
  }

  if (!hasRequiredRoles(getUserRoles(user), requiredRoles, match)) {
    return <UnauthorizedMessage requiredRoles={requiredRoles} />
  }

  return <>{children}</>
}
