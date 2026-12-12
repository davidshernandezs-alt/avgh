import { initializeApp, getApps } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail
} from 'firebase/auth'
import { ref, get, update } from 'firebase/database'
import { db, DB_ROOT, firebaseConfig } from '../firebase'
import { docDigits } from './idDocument'

// App secundaria: permite probar accesos sin desloguear al admin que está usando el panel.
const APP_NAME = 'avgh-access-audit'
const app = getApps().find((a) => a.name === APP_NAME) || initializeApp(firebaseConfig, APP_NAME)
const auth = getAuth(app)

const clean = (value) => String(value || '').trim().toLowerCase()
const codeOf = (err) => String(err && (err.code || err.message) || '')

export function initialPasswordFor(user) {
  const esJuridico = user?.tipoPersona === 'juridico' ||
    /corporativo/i.test(String(user?.tipoAfiliacion || user?.planAfiliacion || ''))
  const rif = docDigits(user?.rif)
  const cedula = docDigits(user?.dni || user?.cedula)
  return esJuridico ? (rif || cedula) : (cedula || rif)
}

export function initialPasswordLabel(user) {
  const esJuridico = user?.tipoPersona === 'juridico' ||
    /corporativo/i.test(String(user?.tipoAfiliacion || user?.planAfiliacion || ''))
  return esJuridico ? 'RIF' : 'Cédula'
}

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

export function passwordLabels(user, typed = '') {
  const out = []
  const add = (label, value) => {
    if (value && !out.includes(label)) out.push(label)
  }
  if (typed) add('personalizada', typed)
  const typedDigits = docDigits(typed)
  if (typedDigits) add('dígitos de clave escrita', typedDigits)
  for (const [key, label] of [['dni', user?.dni], ['cedula', user?.cedula], ['rif', user?.rif]]) {
    const d = docDigits(label)
    if (d.length >= 4) add(key, d)
  }
  return out.slice(0, 2)
}

// Prueba real contra Firebase Auth. Devuelve el primer correo/clave que funciona.
export async function testUserAccess({ user, password = '', emails = null, passwords = null }) {
  // Máximo 2 correos x 2 claves por usuario para no disparar TOO_MANY_ATTEMPTS.
  const emailList = (emails?.length ? emails : candidateEmails(user)).slice(0, 2)
  const passwordList = (passwords?.length ? passwords : candidatePasswords(user, password)).slice(0, 2)
  const labels = passwords?.length ? ['personalizada'] : passwordLabels(user, password)
  let lastError = null
  for (const email of emailList) {
    for (const pwd of passwordList) {
      try {
        const cred = await signInWithEmailAndPassword(auth, email, pwd)
        await signOut(auth)
        return {
          ok: true,
          uid: cred.user.uid,
          email,
          passwordSource: labels[passwordList.indexOf(pwd)] || 'custom',
          emailsTried: emailList,
          passwordSources: labels
        }
      } catch (err) {
        lastError = err
        if (codeOf(err) === 'auth/too-many-requests') {
          return { ok: false, error: 'Firebase bloqueó los intentos por seguridad. Espera unos minutos.', emailsTried: emailList, passwordSources: labels }
        }
      }
    }
  }
  const invalid = lastError && ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found'].includes(codeOf(lastError))
  return {
    ok: false,
    error: invalid
      ? 'No se pudo validar. Firebase no distingue si el correo no existe o la clave no coincide.'
      : (lastError?.message || 'No se pudo validar.'),
    emailsTried: emailList,
    passwordSources: labels
  }
}

async function migrateRepairData(fromUid, toUid, profile) {
  if (!fromUid || fromUid === toUid) return
  const updates = {}
  for (const node of ['inscripciones', 'facturas', 'certificados']) {
    const snap = await get(ref(db, `${DB_ROOT}/${node}/${fromUid}`))
    const data = snap.val()
    if (!data) continue
    for (const [key, value] of Object.entries(data)) {
      updates[`${DB_ROOT}/${node}/${toUid}/${key}`] = value
      updates[`${DB_ROOT}/${node}/${fromUid}/${key}`] = null
    }
  }
  if (profile) {
    updates[`${DB_ROOT}/users/${toUid}`] = profile
    updates[`${DB_ROOT}/users/${fromUid}`] = null
  }
  if (Object.keys(updates).length) await update(ref(db, '/'), updates)
}

export async function repairUserAccess(user) {
  const password = initialPasswordFor(user)
  if (!password) return { ok: false, error: 'Este usuario no tiene cédula ni RIF para crear la clave.' }

  const primary = String(user?.authEmail || user?.email || '').trim().toLowerCase()
  const emails = []
  const add = (e) => { const v = clean(e); if (v.includes('@') && !emails.includes(v)) emails.push(v) }
  if (primary && !primary.endsWith('@avgh.local')) add(primary)
  add(`cedula_${password}@avgh.local`)
  add(`${password}@avgh.local`)
  add(`acceso_${password}@avgh.local`)

  let lastError = null
  for (const email of emails) {
    const test = await testUserAccess({ user, emails: [email], passwords: [password] })
    if (test.ok) {
      await update(ref(db, `${DB_ROOT}/users/${user.uid}`), {
        authEmail: email,
        onboardingCompleted: true
      })
      return { ok: true, uid: test.uid || null, email, passwordLabel: initialPasswordLabel(user) }
    }
    if (test.error?.includes('bloque')) return test

    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password)
      await signOut(auth)
      const profile = {
        ...user,
        email: user?.email || email,
        authEmail: email,
        onboardingCompleted: true
      }
      await migrateRepairData(user.uid, cred.user.uid, profile)
      return { ok: true, uid: cred.user.uid, email, passwordLabel: initialPasswordLabel(user), created: true }
    } catch (err) {
      lastError = err
      if (codeOf(err) === 'auth/too-many-requests') {
        return { ok: false, error: 'Firebase bloqueó los intentos. Espera unos minutos.' }
      }
      if (codeOf(err) !== 'auth/email-already-in-use') {
        return { ok: false, error: err?.message || 'No se pudo reparar el acceso.' }
      }
    }
  }
  return { ok: false, error: lastError?.message || 'No se pudo crear una cuenta disponible para este usuario.' }
}

export async function createAccessAccount({ email = '', password = '', id = '' }) {
  const cleanedEmail = clean(email)
  const cleanedId = docDigits(id || password)
  const candidates = []
  const add = (value) => { const e = clean(value); if (e.includes('@') && !candidates.includes(e)) candidates.push(e) }
  if (cleanedEmail && !cleanedEmail.endsWith('@avgh.local')) add(cleanedEmail)
  if (cleanedId) {
    add(`cedula_${cleanedId}@avgh.local`)
    add(`${cleanedId}@avgh.local`)
    add(`acceso_${cleanedId}@avgh.local`)
  }
  let lastError = null
  for (const candidate of candidates) {
    try {
      const cred = await createUserWithEmailAndPassword(auth, candidate, password)
      await signOut(auth)
      return { uid: cred.user.uid, email: candidate, created: true }
    } catch (err) {
      lastError = err
      if (codeOf(err) === 'auth/too-many-requests') throw err
      if (codeOf(err) !== 'auth/email-already-in-use') throw err
    }
  }
  throw lastError || new Error('No se pudo crear la cuenta de acceso.')
}

export async function sendUserPasswordReset(email) {
  await sendPasswordResetEmail(auth, clean(email))
}
