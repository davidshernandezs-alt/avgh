import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateEmail,
  updatePassword
} from 'firebase/auth'
import { ref, set, update, get, onValue, off } from 'firebase/database'
import { db, DB_ROOT, getAuthSafe } from '../firebase'
import { docDigits, documentMatches, documentPasswordCandidates, normalizeDocument } from '../utils/idDocument'
import { clearLoginAttempts, getLoginAttemptState, registerLoginFailure } from '../utils/loginAttempts'

const AuthContext = createContext(null)

function codeOf(err) {
  return String(err && (err.code || err.message) || '')
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const [loading, setLoading] = useState(true)
  const auth = getAuthSafe()

  useEffect(() => {
    if (!auth) {
      setLoading(false)
      return undefined
    }
    const unsubscribe = onAuthStateChanged(
      auth,
      (fbUser) => {
        setUser(fbUser)
        setLoading(false)
      },
      () => {
        setLoading(false)
      }
    )
    return unsubscribe
  }, [auth])

  useEffect(() => {
    if (!user) {
      setProfile(null)
      setLoading(false)
      return undefined
    }
    const profileRef = ref(db, `${DB_ROOT}/users/${user.uid}`)
    const handler = onValue(
      profileRef,
      (snap) => {
        const data = snap.val() || null
        setProfile(data)
        if (data?.bloqueado === true) {
          setBlocked(true)
          setLoading(false)
          if (auth) {
            signOut(auth).catch(() => {})
          }
        } else {
          setBlocked(false)
          if (!data) setLoading(false)
        }
      },
      () => {
        setProfile(null)
        setLoading(false)
      }
    )
    return () => off(profileRef, 'value', handler)
  }, [user, auth])

  // Los empleados inscritos por la empresa se guardaban bajo un uid sintético
  // (emp_<cedula>). Al crear su cuenta real de Auth hay que mover inscripciones,
  // facturas y certificados a ese uid para que el perfil vea todo.
  const migrateLegacyData = async ({ toUid, dni, fromUids = [] }) => {
    try {
      const [insSnap, facSnap] = await Promise.all([
        get(ref(db, `${DB_ROOT}/inscripciones`)),
        get(ref(db, `${DB_ROOT}/facturas`))
      ])
      const ins = insSnap.val() || {}
      const fac = facSnap.val() || {}
      const sources = new Set(fromUids.filter(Boolean))
      const digits = (dni || '').replace(/\D/g, '')
      for (const [uid, acts] of Object.entries(ins)) {
        if (uid.startsWith(`emp_${digits}`)) sources.add(uid)
        const first = Object.values(acts || {})[0]
        const d = String(first?.user?.dni || first?.user?.cedula || '').replace(/\D/g, '')
        if (digits && d === digits) sources.add(uid)
      }
      const updates = {}
      for (const from of sources) {
        if (!from || from === toUid) continue
        for (const [node, store] of [['inscripciones', ins], ['facturas', fac]]) {
          const dataNode = store[from]
          if (!dataNode) continue
          for (const [key, value] of Object.entries(dataNode)) {
            updates[`${DB_ROOT}/${node}/${toUid}/${key}`] = value
            updates[`${DB_ROOT}/${node}/${from}/${key}`] = null
          }
        }
      }
      // Los empleados de una empresa son afiliados corporativos: aseguramos
      // que su perfil quede marcado aunque la cuenta ya existiera.
      if (digits) {
        try {
          const compSnap = await get(ref(db, `${DB_ROOT}/companies`))
          const companies = compSnap.val() || {}
          let empresa = ''
          for (const comp of Object.values(companies)) {
            const match = Object.values(comp?.employees || {}).find(
              (emp) => String(emp?.dni || '').replace(/\D/g, '') === digits
            )
            if (match) {
              empresa = comp?.nombreEmpresa || emp?.empresa || ''
              break
            }
          }
          if (empresa || Object.values(companies).some((comp) =>
            Object.values(comp?.employees || {}).some((emp) => String(emp?.dni || '').replace(/\D/g, '') === digits)
          )) {
            updates[`${DB_ROOT}/users/${toUid}/afiliado`] = true
            updates[`${DB_ROOT}/users/${toUid}/tipoAfiliacion`] = 'corporativo'
            updates[`${DB_ROOT}/users/${toUid}/planAfiliacion`] = 'corporativo'
            if (empresa) updates[`${DB_ROOT}/users/${toUid}/empresa`] = empresa
          }
        } catch {
          /* ignore */
        }
      }

      if (Object.keys(updates).length) await update(ref(db, '/'), updates)
    } catch (e) {
      console.warn('No se pudieron migrar datos anteriores:', e)
    }
  }

  const performLogin = async (identifier, password) => {
    const currentAuth = getAuthSafe()
    if (!currentAuth) throw new Error('auth-unavailable')
    const cleanId = String(identifier || '').trim()
    const isEmail = cleanId.includes('@')
    // Válido para cédula (V-), RIF (J-) y cualquier otro tipo de documento.
    const cleanDni = docDigits(cleanId)
    const cleanPassDni = docDigits(password)
    const passDigits = docDigits(password)
    const normalizedDoc = isEmail ? '' : normalizeDocument(cleanId)
    // La clave inicial creada por admin/Excel son solo dígitos. Si el usuario
    // escribe "V-1234", "J-1234-5" o "RIF 1234", usamos su versión en dígitos
    // como intento principal (sin sumar intentos fallidos).
    const passwordLooksLikeDocument = /^[VEJPGCMR][\s-]?[\d][\d\s-]*$/i.test(String(password || '').trim())
    const normalizedPassword = passwordLooksLikeDocument ? passDigits : String(password || '')
    const docDigitsOf = (value) => docDigits(value)
    const candidateEmailsForProfile = (u) => {
      const out = []
      const add = (value) => {
        const e = String(value || '').trim().toLowerCase()
        if (e.includes('@') && !out.includes(e)) out.push(e)
      }
      add(u?.authEmail)
      add(u?.email)
      for (const doc of [u?.dni, u?.cedula, u?.rif]) {
        const d = docDigits(doc)
        if (d) {
          if (u?.tipoPersona === 'juridico' || /corporativo/i.test(String(u?.tipoAfiliacion || u?.planAfiliacion || ''))) {
            add(`rif_${d}@avgh.local`)
          }
          add(`cedula_${d}@avgh.local`)
          add(`${d}@avgh.local`)
        }
      }
      return out
    }
    const isBadCredential = (err) => ['auth/wrong-password', 'auth/invalid-credential', 'auth/user-not-found'].includes(codeOf(err))
    const passwordCandidatesFor = (u) => {
      const out = []
      const add = (p) => {
        const value = String(p || '')
        if (value && !out.includes(value)) out.push(value)
      }
      add(normalizedPassword)
      if (u && passDigits.length >= 4) {
        const docs = [u?.dni, u?.cedula, u?.rif].flatMap(documentPasswordCandidates).filter(Boolean)
        if (docs.some((d) => docDigits(d) === passDigits || Number(d) === Number(passDigits))) docs.forEach(add)
      }
      return out.slice(0, 4)
    }

    let lastError = null
    let firebaseTries = 0
    const MAX_FIREBASE_TRIES = 4
    const signInOnce = async (email, passwords) => {
      const e = String(email || '').trim().toLowerCase()
      if (!e.includes('@')) return null
      const list = Array.isArray(passwords) ? passwords : [passwords]
      for (const pwd of list) {
        if (firebaseTries >= MAX_FIREBASE_TRIES) return null
        try {
          firebaseTries += 1
          const cred = await signInWithEmailAndPassword(currentAuth, e, pwd)
          return { cred, email: e }
        } catch (err) {
          lastError = err
          if (codeOf(err) === 'auth/too-many-requests') throw err
          if (!isBadCredential(err)) throw err
        }
      }
      return null
    }
    const moveProfileToAuthUid = async (profileUid, emailUsed) => {
      const authUid = currentAuth.currentUser?.uid
      if (!authUid || !profileUid || authUid === profileUid) return
      const [targetSnap, sourceSnap] = await Promise.all([
        get(ref(db, `${DB_ROOT}/users/${authUid}`)),
        get(ref(db, `${DB_ROOT}/users/${profileUid}`))
      ])
      const target = targetSnap.val() || {}
      const source = sourceSnap.val() || {}
      if (target?.rol === 'admin' || source?.rol === 'admin') return
      const updates = {}

      for (const node of ['inscripciones', 'facturas', 'certificados']) {
        const snap = await get(ref(db, `${DB_ROOT}/${node}/${profileUid}`))
        const data = snap.val()
        if (!data) continue
        for (const [key, value] of Object.entries(data)) {
          updates[`${DB_ROOT}/${node}/${authUid}/${key}`] = value
          updates[`${DB_ROOT}/${node}/${profileUid}/${key}`] = null
        }
      }

      const encSnap = await get(ref(db, `${DB_ROOT}/encuestas`))
      const encuestas = encSnap.val() || {}
      for (const [actividadId, byUid] of Object.entries(encuestas)) {
        if (!byUid?.[profileUid]) continue
        updates[`${DB_ROOT}/encuestas/${actividadId}/${authUid}`] = byUid[profileUid]
        updates[`${DB_ROOT}/encuestas/${actividadId}/${profileUid}`] = null
      }

      updates[`${DB_ROOT}/users/${authUid}`] = {
        ...target,
        ...source,
        authEmail: emailUsed || source.authEmail || target.authEmail || '',
        onboardingCompleted: true,
        uidOrigen: profileUid
      }
      updates[`${DB_ROOT}/users/${profileUid}`] = null
      await update(ref(db, '/'), updates)
    }

    const scoreProfiles = async (candidates) => {
      if (!candidates?.length) return null
      let best = null
      let bestScore = -1
      for (const [uid, u] of candidates) {
        let score = 0
        try {
          const [insSnap, certSnap] = await Promise.all([
            get(ref(db, `${DB_ROOT}/inscripciones/${uid}`)),
            get(ref(db, `${DB_ROOT}/certificados/${uid}`))
          ])
          score += Object.keys(insSnap.val() || {}).length * 10
          score += Object.keys(certSnap.val() || {}).length * 5
        } catch {
          /* ignore */
        }
        if (u?.afiliado === true) score += 1
        if (score > bestScore) {
          bestScore = score
          best = { uid, profile: u }
        }
      }
      return best
    }

    const onSuccess = async (result, profileUid) => {
      if (profileUid) {
        await moveProfileToAuthUid(profileUid, result?.email)
      }
      if (!isEmail) {
        await migrateLegacyData({
          toUid: currentAuth.currentUser?.uid,
          dni: cleanDni,
          fromUids: [`emp_${cleanDni}`]
        })
      }
      return result.cred
    }

    // Login por correo: buscar perfil para probar cédula/RIF como clave inicial.
    if (isEmail) {
      let emailProfile = null
      let emailProfileUid = null
      try {
        const usersSnap = await get(ref(db, `${DB_ROOT}/users`))
        const allUsers = usersSnap.val() || {}
        const matches = Object.entries(allUsers).filter(([, u]) =>
          String(u?.email || '').trim().toLowerCase() === cleanId ||
          String(u?.authEmail || '').trim().toLowerCase() === cleanId
        )
        const best = await scoreProfiles(matches)
        emailProfile = best?.profile || null
        emailProfileUid = best?.uid || null
      } catch {
        /* ignore */
      }
      const emails = [cleanId]
      if (emailProfile) {
        for (const e of candidateEmailsForProfile(emailProfile)) {
          if (!emails.includes(e)) emails.push(e)
        }
      }
      for (const e of emails.slice(0, 3)) {
        const result = await signInOnce(e, passwordCandidatesFor(emailProfile))
        if (result) return onSuccess(result, emailProfileUid)
      }
      throw lastError || new Error('auth/wrong-password')
    }

    if (!cleanDni) throw new Error('auth/user-not-found')

    // 1. Buscar el perfil por documento y usar su correo real de Auth.
    let profileUid = null
    let profile = null
    try {
      const usersSnap = await get(ref(db, `${DB_ROOT}/users`))
      const allUsers = usersSnap.val() || {}
      const matches = Object.entries(allUsers).filter(([, u]) =>
        documentMatches(u?.dni, cleanDni) || documentMatches(u?.cedula, cleanDni) || documentMatches(u?.rif, cleanDni)
      )
      const best = await scoreProfiles(matches)
      profileUid = best?.uid || null
      profile = best?.profile || null
    } catch {
      /* ignore db read errors if rules block it */
    }

    if (profile) {
      const emails = candidateEmailsForProfile(profile)
      const realEmail = emails.find((e) => !e.includes('@avgh.local'))
      const primary = realEmail || emails[0]
      if (primary) {
        for (const e of candidateEmailsForProfile(profile).slice(0, 3)) {
          const result = await signInOnce(e, passwordCandidatesFor(profile))
          if (result) return onSuccess(result, profileUid)
        }
      }
    }

    // 2. Empleados registrados por empresa que aún no tienen cuenta en Auth.
    try {
      const compSnap = await get(ref(db, `${DB_ROOT}/companies`))
      const allCompanies = compSnap.val() || {}
      for (const [, comp] of Object.entries(allCompanies)) {
        const emps = comp.employees || {}
        for (const [, emp] of Object.entries(emps)) {
          if (!documentMatches(emp.dni, cleanDni)) continue
          const empEmails = []
          const addEmpEmail = (value) => {
            const e = String(value || '').trim().toLowerCase()
            if (e.includes('@') && !empEmails.includes(e)) empEmails.push(e)
          }
          addEmpEmail(emp.authEmail)
          addEmpEmail(emp.email)
          for (const doc of [emp.dni, emp.rif]) {
            const d = docDigits(doc)
            if (d) {
              addEmpEmail(`cedula_${d}@avgh.local`)
              addEmpEmail(`${d}@avgh.local`)
            }
          }
          for (const e of empEmails) {
            const result = await signInOnce(e, passwordCandidatesFor(emp))
            if (result) return onSuccess(result)
          }

          const empEmail = emp.email && emp.email.includes('@') && !emp.email.includes('@avgh.local')
            ? emp.email.toLowerCase()
            : `cedula_${cleanDni}@avgh.local`
          try {
            const newCred = await createUserWithEmailAndPassword(currentAuth, empEmail, normalizedPassword)
            const uid = newCred.user.uid
            await set(ref(db, `${DB_ROOT}/users/${uid}`), {
              nombres: emp.nombres || '',
              apellidos: emp.apellidos || '',
              dni: normalizedDoc || emp.dni || '',
              email: empEmail,
              authEmail: empEmail,
              cargo: emp.cargo || '',
              empresa: comp.nombreEmpresa || '',
              tipoPersona: 'natural',
              afiliado: true,
              uidOrigen: `emp_${cleanDni}`,
              fechaRegistro: Date.now()
            })
            await migrateLegacyData({ toUid: uid, dni: cleanDni, fromUids: [`emp_${cleanDni}`] })
            return newCred
          } catch (createErr) {
            if (codeOf(createErr) === 'auth/email-already-in-use') {
              const result = await signInOnce(empEmail, passwordCandidatesFor(emp))
              if (result) return onSuccess(result)
            } else {
              lastError = createErr
            }
          }
        }
      }
    } catch {
      /* ignore */
    }

    // 3. Inscritos registrados por el admin: activar cuenta si la clave es el documento.
    if (cleanPassDni === cleanDni && cleanDni.length >= 4) {
      try {
        const [usersSnap, inscSnap] = await Promise.all([
          get(ref(db, `${DB_ROOT}/users`)),
          get(ref(db, `${DB_ROOT}/inscripciones`))
        ])
        let foundUser = null
        const allUsers = usersSnap.val() || {}
        for (const [uid, u] of Object.entries(allUsers)) {
          if (documentMatches(u?.dni, cleanDni) || documentMatches(u?.cedula, cleanDni) || documentMatches(u?.rif, cleanDni)) {
            foundUser = { uid, data: u }
            break
          }
        }
        if (!foundUser) {
          const ins = inscSnap.val() || {}
          for (const [uid, acts] of Object.entries(ins)) {
            const first = Object.values(acts || {})[0]
            const u = first?.user || {}
            if (documentMatches(u.dni, cleanDni) || documentMatches(u.cedula, cleanDni) || documentMatches(u.rif, cleanDni)) {
              foundUser = { uid, data: u }
              break
            }
          }
        }
        if (foundUser) {
          const u = foundUser.data || {}
          const realEmail = u.email && u.email.includes('@') && !u.email.includes('@avgh.local')
            ? u.email.toLowerCase()
            : ''
          const email = realEmail || u.authEmail || `cedula_${cleanDni}@avgh.local`
          for (const e of [email, `cedula_${cleanDni}@avgh.local`, `${cleanDni}@avgh.local`]) {
            const result = await signInOnce(e, passwordCandidatesFor(u))
            if (result) return onSuccess(result, foundUser.uid)
          }
          try {
            const cred = await createUserWithEmailAndPassword(currentAuth, email, normalizedPassword)
            await set(ref(db, `${DB_ROOT}/users/${cred.user.uid}`), {
              ...u,
              dni: normalizedDoc || u.dni || cleanDni,
              email,
              authEmail: email,
              uidOrigen: foundUser.uid || '',
              fechaRegistro: u.fechaRegistro || Date.now()
            })
            await migrateLegacyData({
              toUid: cred.user.uid,
              dni: cleanDni,
              fromUids: [foundUser.uid, `emp_${cleanDni}`]
            })
            return cred
          } catch (createErr) {
            if (codeOf(createErr) === 'auth/email-already-in-use') {
              const result = await signInOnce(email, passwordCandidatesFor(u))
              if (result) return onSuccess(result, foundUser.uid)
            }
            lastError = createErr
          }
        }
      } catch {
        /* ignore */
      }
    }

    throw lastError || new Error('auth/user-not-found')
  }

  const login = async (identifier, password) => {
    // El contador local solo informa, nunca bloquea antes de llamar a Firebase.
    // Firebase se encarga de bloquear por seguridad si detecta demasiados intentos.
    try {
      const result = await performLogin(identifier, password)
      clearLoginAttempts(identifier)
      return result
    } catch (err) {
      const remaining = registerLoginFailure(identifier)
      err.remainingAttempts = remaining
      err.retryAfterMs = getLoginAttemptState(identifier).retryAfterMs
      throw err
    }
  }

  const register = async (data) => {
    const currentAuth = getAuthSafe()
    if (!currentAuth) throw new Error('auth-unavailable')
    const { dni, password, email, ...profileData } = data
    const cleanDni = (dni || '').trim().replace(/\D/g, '')
    const userEmail = (email || '').trim().toLowerCase() || `cedula_${cleanDni}@avgh.local`

    const usersSnap = await get(ref(db, `${DB_ROOT}/users`))
    const users = usersSnap.val() || {}
    const cleanUserEmail = String(userEmail || '').trim().toLowerCase()

    // Evitar duplicados: si ya existe un perfil con la misma cédula/RIF o correo, no crear otro.
    const existingEmail = Object.entries(users).find(([, u]) =>
      String(u?.email || '').trim().toLowerCase() === cleanUserEmail ||
      String(u?.authEmail || '').trim().toLowerCase() === cleanUserEmail
    )
    if (existingEmail) {
      const err = new Error('Este correo ya está registrado. Usa otro correo o inicia sesión.')
      err.code = 'auth/duplicate-email'
      throw err
    }
    if (cleanDni) {
      const existing = Object.entries(users).find(([, u]) =>
        documentMatches(u?.dni, cleanDni) || documentMatches(u?.cedula, cleanDni) || documentMatches(u?.rif, cleanDni)
      )
      if (existing) {
        const err = new Error('Ya existe un registro con esta cédula/RIF. Inicia sesión o solicita apoyo al administrador.')
        err.code = 'auth/duplicate-id'
        throw err
      }
    }

    let cred
    try {
      cred = await createUserWithEmailAndPassword(currentAuth, userEmail, password)
    } catch (err) {
      if (codeOf(err) === 'auth/email-already-in-use') {
        const duplicate = new Error('Este correo ya está registrado. Usa otro correo o inicia sesión.')
        duplicate.code = 'auth/duplicate-email'
        throw duplicate
      }
      throw err
    }

    const uid = cred.user.uid
    const safe = { ...profileData }
    delete safe.confirm
    await set(ref(db, `${DB_ROOT}/users/${uid}`), {
      ...safe,
      dni: dni ? dni.trim() : '',
      email: userEmail,
      authEmail: userEmail,
      afiliado: data.afiliado === true,
      fechaRegistro: Date.now(),
      notificarNuevo: 'registro'
    })
    return cred.user
  }

  const logout = async () => {
    const currentAuth = getAuthSafe()
    if (currentAuth) await signOut(currentAuth)
  }

  const sendReset = async (identifier) => {
    const currentAuth = getAuthSafe()
    if (!currentAuth) throw new Error('auth-unavailable')
    const raw = String(identifier || '').trim()
    if (!raw) throw new Error('auth/user-not-found')

    let email = raw
    if (!raw.includes('@')) {
      // El usuario puede escribir su cédula: buscamos su correo real en el perfil.
      const digits = raw.replace(/\D/g, '')
      const snap = await get(ref(db, `${DB_ROOT}/users`))
      const users = snap.val() || {}
      const found = Object.values(users).find((u) => {
        const d = String(u?.dni || u?.cedula || '').replace(/\D/g, '')
        return digits && (d === digits || d.includes(digits))
      })
      if (!found) throw new Error('auth/user-not-found')
      email = String(found.email || '').trim()
      if (!email || email.includes('@avgh.local')) throw new Error('auth/no-email')
    }

    await sendPasswordResetEmail(currentAuth, email.toLowerCase())
  }

  const changePassword = async (currentPassword, newPassword) => {
    const currentAuth = getAuthSafe()
    if (!currentAuth || !currentAuth.currentUser) throw new Error('auth-unavailable')
    const email = currentAuth.currentUser.email
    if (!email) throw new Error('auth/no-email')
    const credential = EmailAuthProvider.credential(email, currentPassword)
    await reauthenticateWithCredential(currentAuth.currentUser, credential)
    await updatePassword(currentAuth.currentUser, newPassword)
  }

  const updateProfileData = async (fields) => {
    if (!user) throw new Error('No session')
    const fieldsToSave = { ...fields }
    if (fields.email && auth && auth.currentUser) {
      try {
        await updateEmail(auth.currentUser, fields.email.trim().toLowerCase())
        fieldsToSave.authEmail = fields.email.trim().toLowerCase()
      } catch (err) {
        // Si requiere reautenticación o el email ya está en uso, dejamos que actualice en DB pero informamos o manejamos
        console.warn('Could not update Auth email:', err)
      }
    }
    await update(ref(db, `${DB_ROOT}/users/${user.uid}`), fieldsToSave)
  }

  const clearBlocked = () => setBlocked(false)

  const value = useMemo(
    () => ({
      user,
      profile,
      blocked,
      loading,
      authAvailable: !!auth,
      login,
      register,
      logout,
      sendReset,
      changePassword,
      updateProfileData,
      clearBlocked
    }),
    [user, profile, blocked, loading, auth]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)