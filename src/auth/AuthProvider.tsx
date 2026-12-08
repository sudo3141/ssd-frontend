import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ApiError } from '../services/api-client'
import {
  loginRequest,
  logoutRequest,
  refreshRequest,
  registerRequest,
  type AuthResponse,
  type AuthUser,
  type LoginInput,
  type RegisterInput,
} from '../services/auth-api'

export type { AuthUser } from '../services/auth-api'

/** Refresh the access token this long before it actually expires. */
const REFRESH_SKEW_MS = 60_000
/** Another tab may have just rotated the refresh cookie; wait and retry once. */
const REFRESH_RETRY_DELAY_MS = 750

interface Session {
  accessToken: string
  expiresAt: number
  user: AuthUser
}

export interface AuthContextValue {
  isLoading: boolean
  isAuthenticated: boolean
  user: AuthUser | null
  /** Returns a valid access token, refreshing it if needed. Throws when signed out. */
  getAccessToken: () => Promise<string>
  login: (input: LoginInput) => Promise<AuthUser>
  register: (input: RegisterInput) => Promise<AuthUser>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function toSession(response: AuthResponse): Session {
  return {
    accessToken: response.accessToken,
    expiresAt: Date.parse(response.expiresAt),
    user: response.user,
  }
}

function isUnauthorized(error: unknown) {
  return error instanceof ApiError && error.status === 401
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.')
  }
  return context
}

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  // Start in the loading state so SSR and the first client render agree; the
  // session is restored from the refresh cookie in an effect (client only).
  const [isLoading, setIsLoading] = useState(true)

  const sessionRef = useRef<Session | null>(null)
  const refreshInFlight = useRef<Promise<Session | null> | null>(null)

  const applySession = useCallback((next: Session | null) => {
    sessionRef.current = next
    setSession(next)
  }, [])

  /** Single-flight refresh: concurrent callers share one network request. */
  const refreshSession = useCallback((): Promise<Session | null> => {
    if (refreshInFlight.current) {
      return refreshInFlight.current
    }

    const run = async () => {
      try {
        return toSession(await refreshRequest())
      } catch (error) {
        if (!isUnauthorized(error)) {
          throw error
        }
        // Another tab may have rotated the cookie a moment ago; retry once.
        await delay(REFRESH_RETRY_DELAY_MS)
        try {
          return toSession(await refreshRequest())
        } catch (retryError) {
          if (isUnauthorized(retryError)) {
            return null
          }
          throw retryError
        }
      }
    }

    const promise = run()
      .then((next) => {
        applySession(next)
        return next
      })
      .finally(() => {
        refreshInFlight.current = null
      })

    refreshInFlight.current = promise
    return promise
  }, [applySession])

  useEffect(() => {
    let cancelled = false

    refreshSession()
      .catch(() => null)
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [refreshSession])

  const getAccessToken = useCallback(async () => {
    const current = sessionRef.current
    if (current && current.expiresAt - Date.now() > REFRESH_SKEW_MS) {
      return current.accessToken
    }

    const next = await refreshSession()
    if (!next) {
      throw new Error('You are not logged in.')
    }
    return next.accessToken
  }, [refreshSession])

  const login = useCallback(
    async (input: LoginInput) => {
      const next = toSession(await loginRequest(input))
      applySession(next)
      return next.user
    },
    [applySession],
  )

  const register = useCallback(
    async (input: RegisterInput) => {
      const next = toSession(await registerRequest(input))
      applySession(next)
      return next.user
    },
    [applySession],
  )

  const logout = useCallback(async () => {
    try {
      await logoutRequest()
    } catch {
      // Clear the local session even if the server call fails.
    } finally {
      applySession(null)
    }
  }, [applySession])

  const value = useMemo<AuthContextValue>(
    () => ({
      isLoading,
      isAuthenticated: session !== null,
      user: session?.user ?? null,
      getAccessToken,
      login,
      register,
      logout,
    }),
    [getAccessToken, isLoading, login, logout, register, session],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
