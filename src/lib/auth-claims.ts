import type { AuthUser } from '../services/auth-api'

export function getUserRoles(user: AuthUser | null | undefined): string[] {
  return user?.roles ?? []
}

export function hasRequiredRoles(
  userRoles: string[],
  requiredRoles: string[],
  match: 'all' | 'any' = 'all',
) {
  if (requiredRoles.length === 0) {
    return true
  }

  return match === 'all'
    ? requiredRoles.every((role) => userRoles.includes(role))
    : requiredRoles.some((role) => userRoles.includes(role))
}
