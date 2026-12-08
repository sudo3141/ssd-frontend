function readEnvValue(value: string | undefined) {
  return value?.trim() ?? ''
}

/**
 * Base URL prepended to every API path (paths already start with `/api`).
 * Empty by default: the frontend and backend share an origin in production
 * (edge Nginx routes /api to the backend) and the Vite dev server proxies /api
 * to the local backend, so the refresh-token cookie stays same-origin.
 */
export const apiConfig = {
  baseUrl: readEnvValue(import.meta.env.VITE_API_BASE_URL).replace(/\/+$/, ''),
}
