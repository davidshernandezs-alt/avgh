import { initializeApp, getApps } from 'firebase/app'
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail
} from 'firebase/auth'
import { firebaseConfig } from '../firebase'
import { docDigits } from './idDocument'

// App secundaria: permite probar accesos sin desloguear al admin que está usando el panel.
const APP_NAME = 'avgh-access-audit'
const app = getApps().find((a) => a.name === APP_NAME) || initializeApp(firebaseConfig, APP_NAME)
const auth = getAuth(app)

const clean = (value) => String(value || '').trim().toLowerCase()
const codeOf = (err) => String(err && (err.code || err.message) || '')

export function candidateEmails(user) {
  const out = []
  const add = (value) => {
    const e = clean(value)
    if (e.includes('@') && !out.includes(e)) out.push(e)
  }
  add(user?.authEmail)
  add(user?.email)
  for (const doc of [user?.dni, user?.cedula, user?.rif]) {
    const d = docDigits(doc)
    if (d) {
      add(`cedula_${d}@avgh.local`)
      add(`${d}@avgh.local`)
    }
  }
  return out
}

export function candidatePasswords(user, typed = '') {
  const out = []
  const add = (value) => {
    const v = String(value || '')
    if (v && !out.includes(v)) out.push(v)
  }
  if (typed) add(typed)
  const typedDigits = docDigits(typed)
  if (typedDigits) add(typedDigits)
  for (const doc of [user?.dni, user?.cedula, user?.rif]) {
    const d = docDigits(doc)
    if (d.length >= 4) add(d)
  }
  return out.slice(0, 4)
}

// Prueba real contra Firebase Auth. Devuelve el primer correo/clave que funciona.
export async function testUserAccess({ user, password = '', emails = null, passwords = null }) {
  // Máximo 2 correos x 2 claves por usuario para no disparar TOO_MANY_ATTEMPTS.
  const emailList = (emails?.length ? emails : candidateEmails(user)).slice(0, 2)
  const passwordList = (passwords?.length ? passwords : candidatePasswords(user, password)).slice(0, 2)
  let lastError = null
  for (const email of emailList) {
    for (const pwd of passwordList) {
      try {
        const cred = await signInWithEmailAndPassword(auth, email, pwd)
        await signOut(auth)
        return { ok: true, email, passwordSource: pwd === docDigits(user?.dni) ? 'dni' : pwd === docDigits(user?.cedula) ? 'cedula' : pwd === docDigits(user?.rif) ? 'rif' : 'custom' }
      } catch (err) {
        lastError = err
        if (codeOf(err) === 'auth/too-many-requests') {
          return { ok: false, error: 'Firebase bloqueó los intentos por seguridad. Espera unos minutos.' }
        }
      }
    }
  }
  return {
    ok: false,
    error: lastError ? (codeOf(lastError) === 'auth/invalid-credential' || codeOf(lastError) === 'auth/wrong-password'
      ? 'Correo o clave no coinciden.'
      : lastError.message || 'No se pudo validar.') : 'Sin datos suficientes para probar.'
  }
}

export async function sendUserPasswordReset(email) {
  await sendPasswordResetEmail(auth, clean(email))
}
