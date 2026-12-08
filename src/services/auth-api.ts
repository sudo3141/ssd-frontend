import { apiRequest } from './api-client'

export interface AuthUser {
  id: string
  email: string
  displayName: string
  avatarUrl: string | null
  roles: string[]
}

export interface AuthResponse {
  accessToken: string
  expiresAt: string
  user: AuthUser
}

export interface LoginInput {
  email: string
  password: string
}

export interface RegisterInput extends LoginInput {
  displayName: string
}

// The refresh token travels only as an httpOnly cookie scoped to /api/auth;
// apiRequest sends it because it uses `credentials: 'include'`.

export function loginRequest(input: LoginInput) {
  return apiRequest<AuthResponse>('/api/auth/login', { method: 'POST', body: input })
}

export function registerRequest(input: RegisterInput) {
  return apiRequest<AuthResponse>('/api/auth/register', { method: 'POST', body: input })
}

export function refreshRequest() {
  return apiRequest<AuthResponse>('/api/auth/refresh', { method: 'POST' })
}

export function logoutRequest() {
  return apiRequest<void>('/api/auth/logout', { method: 'POST' })
}

export function getMe(accessToken: string) {
  return apiRequest<AuthUser>('/api/users/me', { accessToken })
}
