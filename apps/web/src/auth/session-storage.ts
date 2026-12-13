const sessionKey = 'incubyte.accessToken'

export function readStoredToken() {
  try {
    return sessionStorage.getItem(sessionKey)
  } catch {
    return null
  }
}

export function storeToken(token: string | null) {
  try {
    if (token === null) sessionStorage.removeItem(sessionKey)
    else sessionStorage.setItem(sessionKey, token)
  } catch {
    // Storage can be disabled by the browser. The current document can still sign in.
  }
}

// The expiry is a local cutoff. The API verifies the signature and authorizes the identity.
export function tokenExpiry(token: string) {
  const payload = /^[\w-]+\.([\w-]+)\.[\w-]+$/.exec(token)?.[1]
  if (!payload) return 0
  try {
    const { exp } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
    return Number.isSafeInteger(exp) && Number.isSafeInteger(exp * 1000) ? exp * 1000 : 0
  } catch {
    return 0
  }
}
