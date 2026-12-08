/**
 * Only allow same-origin relative paths as post-login redirects, so
 * `/auth?redirect=...` cannot be abused as an open redirect.
 */
export function sanitizeReturnToPath(returnTo: string | undefined, fallback = '/') {
  if (!returnTo) {
    return fallback
  }

  const trimmed = returnTo.trim()

  if (!trimmed.startsWith('/')) {
    return fallback
  }

  // Protocol-relative (`//evil`) and backslash variants (`/\evil`) that
  // browsers normalise to another origin.
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback
  }

  return trimmed
}

export function getCurrentReturnTo(fallback = '/') {
  if (typeof window === 'undefined') {
    return fallback
  }

  const returnTo = `${window.location.pathname}${window.location.search}${window.location.hash}`
  return returnTo || fallback
}
