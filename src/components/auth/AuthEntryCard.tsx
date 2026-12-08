import { AlertCircle, LogIn, UserPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth, type AuthUser } from '../../auth/AuthProvider'
import { ApiError } from '../../services/api-client'

export type AuthMode = 'login' | 'register'

interface AuthEntryCardProps {
  title?: string
  mode: AuthMode
  onModeChange: (mode: AuthMode) => void
  onAuthenticated?: (user: AuthUser) => void
}

type FieldErrors = Partial<Record<'email' | 'password' | 'displayName', string>>

const inputClassName =
  'w-full rounded-[0.68rem] border border-[var(--chip-line)] bg-[var(--chip-bg)] px-[0.7rem] py-[0.55rem] text-[0.88rem] text-[var(--sea-ink)] outline-none focus:border-[color-mix(in_oklab,var(--lagoon-deep)_55%,var(--chip-line))] aria-[invalid=true]:border-[color-mix(in_oklab,var(--line)_40%,#ff7373_60%)]'

const labelClassName =
  'mb-1 block text-[0.72rem] font-bold uppercase tracking-[0.1em] text-[var(--sea-ink-soft)]'

function pickFieldErrors(errors: Record<string, string[]>): FieldErrors {
  const result: FieldErrors = {}
  for (const key of ['email', 'password', 'displayName'] as const) {
    const messages = errors[key]
    if (messages && messages.length > 0) {
      result[key] = messages.join(' ')
    }
  }
  return result
}

export default function AuthEntryCard({
  title = 'Continue to Projects',
  mode,
  onModeChange,
  onAuthenticated,
}: AuthEntryCardProps) {
  const { login, register } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [pending, setPending] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  const tabButtonBase =
    'rounded-[0.68rem] border border-[var(--chip-line)] bg-[var(--chip-bg)] px-[0.6rem] py-[0.48rem] text-[0.82rem] font-bold text-[var(--sea-ink-soft)]'
  const activeTab =
    'border-[color-mix(in_oklab,var(--lagoon-deep)_42%,var(--chip-line))] bg-[color-mix(in_oklab,var(--chip-bg)_76%,rgba(79,184,178,0.2)_24%)] text-[var(--sea-ink)]'

  const switchMode = (next: AuthMode) => {
    setErrorMessage(null)
    setFieldErrors({})
    onModeChange(next)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending) return

    setPending(true)
    setErrorMessage(null)
    setFieldErrors({})

    try {
      const user =
        mode === 'login'
          ? await login({ email: email.trim(), password })
          : await register({ email: email.trim(), password, displayName: displayName.trim() })
      setPassword('')
      onAuthenticated?.(user)
    } catch (error) {
      if (error instanceof ApiError) {
        const fields = pickFieldErrors(error.fieldErrors)
        setFieldErrors(fields)
        const hasFieldErrors = Object.keys(fields).length > 0
        const general = error.fieldErrors.general?.join(' ')
        setErrorMessage(
          general ??
            (hasFieldErrors ? 'Please fix the highlighted fields.' : error.message),
        )
      } else {
        setErrorMessage('Could not reach the server. Please try again.')
      }
    } finally {
      setPending(false)
    }
  }

  const isRegister = mode === 'register'

  return (
    <div>
      <p className="mb-2 text-[0.69rem] font-bold uppercase tracking-[0.16em] text-[var(--kicker)]">Authentication</p>
      <h2 className="mb-4 text-2xl font-semibold text-[var(--sea-ink)]">{title}</h2>

      <div className="mb-[0.8rem] grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => switchMode('login')}
          className={`${tabButtonBase} ${mode === 'login' ? activeTab : ''}`}
        >
          Log in
        </button>
        <button
          type="button"
          onClick={() => switchMode('register')}
          className={`${tabButtonBase} ${isRegister ? activeTab : ''}`}
        >
          Register
        </button>
      </div>

      <form className="grid gap-[0.7rem]" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {isRegister ? (
          <div>
            <label htmlFor="auth-display-name" className={labelClassName}>Display name</label>
            <input
              id="auth-display-name"
              type="text"
              autoComplete="nickname"
              required
              maxLength={50}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              aria-invalid={fieldErrors.displayName ? true : undefined}
              className={inputClassName}
            />
            {fieldErrors.displayName ? (
              <p className="mt-1 text-[0.75rem] text-[#e05a5a]">{fieldErrors.displayName}</p>
            ) : null}
          </div>
        ) : null}

        <div>
          <label htmlFor="auth-email" className={labelClassName}>Email</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={fieldErrors.email ? true : undefined}
            className={inputClassName}
          />
          {fieldErrors.email ? (
            <p className="mt-1 text-[0.75rem] text-[#e05a5a]">{fieldErrors.email}</p>
          ) : null}
        </div>

        <div>
          <label htmlFor="auth-password" className={labelClassName}>Password</label>
          <input
            id="auth-password"
            type="password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={fieldErrors.password ? true : undefined}
            className={inputClassName}
          />
          {fieldErrors.password ? (
            <p className="mt-1 text-[0.75rem] text-[#e05a5a]">{fieldErrors.password}</p>
          ) : isRegister ? (
            <p className="mt-1 text-[0.72rem] text-[var(--sea-ink-soft)]">
              At least 8 characters, with an uppercase letter, a lowercase letter and a digit.
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={pending}
          className="mt-1 inline-flex w-full items-center justify-center gap-[0.45rem] rounded-full border border-[rgba(50,143,151,0.35)] bg-[rgba(79,184,178,0.16)] px-[0.9rem] py-[0.6rem] text-[0.88rem] font-bold text-[var(--lagoon-deep)] disabled:cursor-not-allowed disabled:opacity-65"
        >
          {isRegister ? <UserPlus size={15} /> : <LogIn size={15} />}
          <span>
            {pending
              ? isRegister ? 'Creating account...' : 'Signing in...'
              : isRegister ? 'Create account' : 'Log in'}
          </span>
        </button>
      </form>

      {errorMessage ? (
        <div className="mt-[0.7rem] inline-flex items-center gap-[0.45rem] rounded-xl border border-[color-mix(in_oklab,var(--line)_62%,#ff7373_38%)] bg-[color-mix(in_oklab,var(--surface)_72%,#ffe9e9_28%)] px-[0.7rem] py-[0.58rem] text-[0.82rem] text-[var(--sea-ink)] animate-in fade-in zoom-in-95 duration-200" role="alert">
          <AlertCircle size={15} />
          <span>{errorMessage}</span>
        </div>
      ) : null}
    </div>
  )
}
