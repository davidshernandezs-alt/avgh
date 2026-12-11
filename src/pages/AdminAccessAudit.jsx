import { useMemo, useState } from 'react'
import { FaUserCheck, FaCircleCheck, FaCircleXmark, FaEnvelope, FaRotate, FaTriangleExclamation } from 'react-icons/fa6'
import { ref, update } from 'firebase/database'
import { db, DB_ROOT } from '../firebase'
import { useAllUsers } from '../data/useData'
import { getMissingProfileFields } from '../utils/profileCompletion'
import { candidateEmails, candidatePasswords, sendUserPasswordReset, testUserAccess } from '../utils/accessTest'

function clientName(user) {
  const full = `${user?.nombres || ''} ${user?.apellidos || ''}`.trim()
  if (user?.tipoPersona === 'juridico') return user.nombreEmpresa || full || user?.email || '?'
  return full || user?.email || user?.dni || '?'
}

function docOf(user) {
  return user?.dni || user?.cedula || user?.rif || '—'
}

function docKey(user) {
  const value = String(user?.dni || user?.cedula || user?.rif || '').replace(/\D/g, '')
  return value || String(user?.email || '').trim().toLowerCase()
}

export default function AdminAccessAudit() {
  const { items, loading } = useAllUsers()
  const [search, setSearch] = useState('')
  const [results, setResults] = useState({})
  const [busyUid, setBusyUid] = useState(null)
  const [typedPasswords, setTypedPasswords] = useState({})
  const [msg, setMsg] = useState('')

  const users = useMemo(() => items.filter((u) => u.rol !== 'admin'), [items])
  const dupGroups = useMemo(() => {
    const map = new Map()
    users.forEach((u) => {
      const k = docKey(u)
      if (!k || k === '—') return
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(u)
    })
    return new Map([...map.entries()].filter(([, arr]) => arr.length > 1))
  }, [users])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return users
    return users.filter((u) =>
      [clientName(u), u.email, u.dni, u.cedula, u.rif, u.authEmail].some((v) => String(v || '').toLowerCase().includes(q))
    )
  }, [users, search])

  const runTest = async (u) => {
    setBusyUid(u.uid)
    setMsg('')
    setResults((p) => ({ ...p, [u.uid]: { testing: true } }))
    try {
      const result = await testUserAccess({ user: u, password: typedPasswords[u.uid] || '' })
      if (result.ok) {
        await update(ref(db, `${DB_ROOT}/users/${u.uid}`), { authEmail: result.email })
      }
      setResults((p) => ({ ...p, [u.uid]: result }))
    } catch (err) {
      setResults((p) => ({ ...p, [u.uid]: { ok: false, error: err?.message || 'Error al probar.' } }))
    } finally {
      setBusyUid(null)
    }
  }

  const runAll = async () => {
    setMsg('')
    const pendientes = filtered.filter((u) => !results[u.uid]?.ok)
    if (!pendientes.length) {
      setMsg('Todos los usuarios visibles ya tienen una prueba exitosa.')
      return
    }
    if (!window.confirm(`Se probarán ${pendientes.length} usuario(s). Si Firebase detecta muchos intentos, la prueba se detendrá. ¿Continuar?`)) return
    for (const u of pendientes) {
      const resultado = await testUserAccess({ user: u, password: typedPasswords[u.uid] || '' })
      if (resultado.ok) {
        await update(ref(db, `${DB_ROOT}/users/${u.uid}`), { authEmail: resultado.email })
      }
      setResults((p) => ({ ...p, [u.uid]: resultado }))
      if (resultado.error?.includes('bloque')) {
        setMsg('Prueba detenida: Firebase bloqueó los intentos. Espera unos minutos.')
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 1200))
    }
  }

  const sendReset = async (u) => {
    const email = u.authEmail || u.email
    if (!email) {
      setMsg('Este usuario no tiene correo para enviar el restablecimiento.')
      return
    }
    setBusyUid(u.uid)
    setMsg('')
    try {
      await sendUserPasswordReset(email)
      setMsg(`Correo de restablecimiento enviado a ${email}.`)
    } catch (err) {
      setMsg(err?.message || 'No se pudo enviar el restablecimiento.')
    } finally {
      setBusyUid(null)
    }
  }

  const exitosos = users.filter((u) => results[u.uid]?.ok).length
  const fallidos = users.filter((u) => results[u.uid] && !results[u.uid]?.ok && !results[u.uid]?.testing).length

  return (
    <section className="panel">
      <div className="panel-head">
        <FaUserCheck />
        <h3>Diagnóstico de accesos</h3>
      </div>
      <p className="auth-hint">
        Prueba el acceso real de cada usuario con su cédula/RIF como clave inicial. Si el usuario cambió su clave,
        escríbela en el campo “Clave personalizada” antes de probar. El admin no se desloguea.
      </p>

      <div className="total-bar" style={{ marginBottom: '14px' }}>
        <div><span>Usuarios</span><strong>{users.length}</strong></div>
        <div><span>Accesos OK</span><strong>{exitosos}</strong></div>
        <div><span>Fallidos</span><strong>{fallidos}</strong></div>
        <div><span>Posibles duplicados</span><strong>{dupGroups.size}</strong></div>
      </div>

      {msg && <p className="form-success">{msg}</p>}

      <div className="btn-row" style={{ marginBottom: '14px', flexWrap: 'wrap' }}>
        <input
          type="text"
          className="input"
          style={{ maxWidth: '360px' }}
          placeholder="Buscar por nombre, cédula, RIF o correo..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button className="btn btn-outline btn-sm" onClick={runAll} disabled={!!busyUid}>
          <FaRotate /> Probar visibles
        </button>
      </div>

      {loading ? (
        <div className="loading">Cargando usuarios...</div>
      ) : (
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Documento</th>
                <th>Correo</th>
                <th>Datos</th>
                <th>Clave personalizada</th>
                <th>Resultado</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((u) => {
                const r = results[u.uid]
                const missing = getMissingProfileFields(u)
                const duplicated = dupGroups.has(docKey(u))
                return (
                  <tr key={u.uid}>
                    <td>
                      <div className="admin-student">
                        <strong>{clientName(u)}</strong>
                        <span className="list-sub">{u.tipoPersona === 'juridico' ? 'Jurídico' : 'Natural'}</span>
                      </div>
                    </td>
                    <td>
                      {docOf(u)}
                      {duplicated && <span className="badge badge-pendiente" style={{ marginLeft: '6px' }}>Duplicado</span>}
                    </td>
                    <td>{u.authEmail || u.email || '—'}</td>
                    <td>
                      {missing.length ? (
                        <span className="badge badge-pendiente" title={missing.join(', ')}>Faltan {missing.length}</span>
                      ) : (
                        <span className="badge badge-activo">OK</span>
                      )}
                    </td>
                    <td>
                      <input
                        type="password"
                        className="input"
                        style={{ maxWidth: '160px' }}
                        placeholder="Opcional"
                        value={typedPasswords[u.uid] || ''}
                        onChange={(e) => setTypedPasswords((p) => ({ ...p, [u.uid]: e.target.value }))}
                      />
                    </td>
                    <td>
                      {r?.testing ? (
                        <span className="auth-hint">Probando...</span>
                      ) : r?.ok ? (
                        <span className="badge badge-activo"><FaCircleCheck /> OK · {r.email}</span>
                      ) : r?.error ? (
                        <span className="badge badge-bloqueado"><FaCircleXmark /> {r.error}</span>
                      ) : (
                        <span className="auth-hint">Sin probar</span>
                      )}
                    </td>
                    <td>
                      <div className="btn-row btn-row-sm" style={{ flexWrap: 'wrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => runTest(u)} disabled={!!busyUid}>
                          <FaUserCheck /> Probar
                        </button>
                        <button className="btn btn-outline btn-sm" onClick={() => sendReset(u)} disabled={!!busyUid} title="Enviar correo de restablecimiento">
                          <FaEnvelope />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="auth-hint" style={{ marginTop: '12px' }}>
        <FaTriangleExclamation /> No es posible “ver” las contraseñas de Firebase: están cifradas. Esta herramienta comprueba
        si una clave funciona, pero no muestra ni recupera claves.
      </p>
    </section>
  )
}
