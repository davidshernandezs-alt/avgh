// Control local de intentos de login para no caer en el bloqueo de Firebase
// (TOO_MANY_ATTEMPTS_TRY_LATER). Firebase no expone cuántos intentos quedan,
// así que mostramos una cuenta clara y pausamos antes de seguir enviando.
const MAX_ATTEMPTS = 3
const WINDOW_MS = 15 * 60 * 1000
const PREFIX = 'avgh_login_attempts_'

function keyOf(identifier) {
  const raw = String(identifier || '').trim().toLowerCase()
  return raw.replace(/\D/g, '') || raw || 'unknown'
}

function storage() {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function getLoginAttemptState(identifier) {
  const store = storage()
  const key = `${PREFIX}${keyOf(identifier)}`
  if (!store) return { attempts: 0, remaining: MAX_ATTEMPTS, blocked: false, retryAfterMs: 0 }
  let state = null
  try {
    state = JSON.parse(store.getItem(key) || 'null')
  } catch {
    state = null
  }
  const now = Date.now()
  if (!state || !state.firstAt || now - Number(state.firstAt) >= WINDOW_MS) {
    try { store.removeItem(key) } catch { /* ignore */ }
    return { attempts: 0, remaining: MAX_ATTEMPTS, blocked: false, retryAfterMs: 0 }
  }
  const attempts = Math.max(0, Number(state.attempts) || 0)
  const blocked = attempts >= MAX_ATTEMPTS
  return {
    attempts,
    remaining: Math.max(0, MAX_ATTEMPTS - attempts),
    blocked,
    retryAfterMs: blocked ? Math.max(0, WINDOW_MS - (now - Number(state.firstAt))) : 0
  }
}

export function registerLoginFailure(identifier) {
  const store = storage()
  const key = `${PREFIX}${keyOf(identifier)}`
  if (!store) return MAX_ATTEMPTS - 1
  const current = getLoginAttemptState(identifier)
  if (current.blocked) return 0
  const attempts = current.attempts + 1
  try {
    store.setItem(key, JSON.stringify({ attempts, firstAt: current.attempts ? getFirstAt(store, key) : Date.now() }))
  } catch { /* ignore */ }
  return Math.max(0, MAX_ATTEMPTS - attempts)
}

function getFirstAt(store, key) {
  try {
    const parsed = JSON.parse(store.getItem(key) || 'null')
    return parsed?.firstAt || Date.now()
  } catch {
    return Date.now()
  }
}

export function clearLoginAttempts(identifier) {
  const store = storage()
  if (!store) return
  try { store.removeItem(`${PREFIX}${keyOf(identifier)}`) } catch { /* ignore */ }
}

export function formatRetryTime(ms) {
  const minutes = Math.max(1, Math.ceil(Number(ms || 0) / 60000))
  return `${minutes} minuto${minutes === 1 ? '' : 's'}`
}

export { MAX_ATTEMPTS }
