import { useMemo, useState } from 'react'
import { FaUserCheck, FaCircleCheck, FaCircleXmark, FaEnvelope, FaRotate, FaTriangleExclamation } from 'react-icons/fa6'
import { ref, update } from 'firebase/database'
import { db, DB_ROOT } from '../firebase'
import { useAllUsers } from '../data/useData'
import { getMissingProfileFields } from '../utils/profileCompletion'
import { createAccessAccount, initialPasswordFor, initialPasswordLabel, repairUserAccess, sendUserPasswordReset, testUserAccess } from '../utils/accessTest'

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
  const [typedEmails, setTypedEmails] = useState({})
  const [msg, setMsg] = useState('')
  const [viewFilter, setViewFilter] = useState('all')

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
    let out = users
    if (q) {
      out = out.filter((u) =>
        [
          clientName(u), u.nombres, u.apellidos, u.nombreEmpresa, u.empresa,
          u.email, u.authEmail, u.dni, u.cedula, u.rif, u.codigoAfiliado
        ].some((v) => String(v || '').toLowerCase().includes(q))
      )
    }
    if (viewFilter === 'failed') out = out.filter((u) => results[u.uid] && !results[u.uid]?.ok && !results[u.uid]?.testing)
    else if (viewFilter === 'ok') out = out.filter((u) => results[u.uid]?.ok)
    else if (viewFilter === 'untested') out = out.filter((u) => !results[u.uid] || results[u.uid]?.testing)
    return out
  }, [users, search, viewFilter, results])

  const runTest = async (u) => {
    setBusyUid(u.uid)
    setMsg('')
    setResults((p) => ({ ...p, [u.uid]: { testing: true } }))
    try {
      const result = await testUserAccess({
        user: u,
        password: typedPasswords[u.uid] || '',
        emails: typedEmails[u.uid] ? [typedEmails[u.uid], ...candidateEmails(u)] : null
      })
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
      const resultado = await testUserAccess({
        user: u,
        password: typedPasswords[u.uid] || '',
        emails: typedEmails[u.uid] ? [typedEmails[u.uid], ...candidateEmails(u)] : null
      })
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

  const repairOne = async (u) => {
    if (!window.confirm(`¿Reparar acceso de ${clientName(u)}?\n\nSe usará la ${initialPasswordLabel(u)} como clave inicial. Si no existe cuenta, se creará una cuenta de acceso.`)) return
    setBusyUid(u.uid)
    setMsg('')
    setResults((p) => ({ ...p, [u.uid]: { testing: true } }))
    try {
      const resultado = await repairUserAccess(u)
      setResults((p) => ({ ...p, [u.uid]: { ...resultado, passwordSources: [initialPasswordLabel(u)] } }))
      if (resultado.ok) setMsg(`Acceso reparado: ${resultado.email}`)
    } catch (err) {
      setResults((p) => ({ ...p, [u.uid]: { ok: false, error: err?.message || 'No se pudo reparar.' } }))
    } finally {
      setBusyUid(null)
    }
  }

  const repairFailed = async () => {
    const fallidos = users.filter((u) => results[u.uid] && !results[u.uid]?.ok && !results[u.uid]?.testing)
    if (!fallidos.length) {
      setMsg('No hay accesos fallidos para reparar.')
      return
    }
    if (!window.confirm(`Se intentará reparar ${fallidos.length} acceso(s) fallido(s). Se creará una cuenta de acceso cuando no exista. ¿Continuar?`)) return
    for (const u of fallidos) {
      setBusyUid(u.uid)
      setResults((p) => ({ ...p, [u.uid]: { testing: true } }))
      try {
        const resultado = await repairUserAccess(u)
        setResults((p) => ({ ...p, [u.uid]: { ...resultado, passwordSources: [initialPasswordLabel(u)] } }))
        if (resultado.error?.includes('bloque')) {
          setMsg('Reparación detenida: Firebase bloqueó los intentos. Espera unos minutos.')
          break
        }
      } catch (err) {
        setResults((p) => ({ ...p, [u.uid]: { ok: false, error: err?.message || 'No se pudo reparar.' } }))
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    setBusyUid(null)
  }

  const repairAll = async () => {
    const objetivos = users.filter((u) => !results[u.uid]?.ok)
    if (!objetivos.length) {
      setMsg('Todos los usuarios ya tienen un acceso reparado/validado.')
      return
    }
    if (!window.confirm(`Se intentará reparar ${objetivos.length} usuario(s) con clave inicial por documento (cédula/RIF). Se crearán cuentas donde falten y se moverán sus datos al UID nuevo. ¿Continuar?`)) return
    setMsg(`Reparando 0 de ${objetivos.length}...`)
    let reparados = 0
    for (const u of objetivos) {
      setBusyUid(u.uid)
      setResults((p) => ({ ...p, [u.uid]: { testing: true } }))
      try {
        const resultado = await repairUserAccess(u)
        setResults((p) => ({ ...p, [u.uid]: { ...resultado, passwordSources: [initialPasswordLabel(u)] } }))
        if (resultado.ok) reparados += 1
        if (resultado.error?.includes('bloque')) {
          setMsg(`Reparación detenida: Firebase bloqueó los intentos. Se repararon ${reparados}. Espera unos minutos.`)
          break
        }
      } catch (err) {
        setResults((p) => ({ ...p, [u.uid]: { ok: false, error: err?.message || 'No se pudo reparar.' } }))
      }
      setMsg(`Reparando ${reparados} de ${objetivos.length}...`)
      await new Promise((resolve) => setTimeout(resolve, 1200))
    }
    setBusyUid(null)
    setMsg(`Reparación terminada. Accesos reparados: ${reparados}.`)
  }

  const sendReset = async (u) => {
    const email = typedEmails[u.uid] || u.authEmail || u.email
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
  const sinProbar = users.length - exitosos - fallidos

  const exportFailed = () => {
    const failed = users.filter((u) => results[u.uid] && !results[u.uid]?.ok && !results[u.uid]?.testing)
    if (!failed.length) {
      setMsg('No hay fallidos para descargar.')
      return
    }
    const rows = [
      ['Nombre', 'Documento', 'Correo perfil', 'Correos probados', 'Claves probadas', 'Error'],
      ...failed.map((u) => [
        clientName(u),
        docOf(u),
        u.authEmail || u.email || '',
        (results[u.uid]?.emailsTried || []).join(' / '),
        (results[u.uid]?.passwordSources || []).join(', '),
        results[u.uid]?.error || ''
      ])
    ]
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `fallidos_acceso_${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <FaUserCheck />
        <h3>Diagnóstico de accesos</h3>
      </div>
      <p className="auth-hint">
        Aquí puedes verificar y reparar el acceso de los usuarios. Para probar, usa su cédula/RIF o escribe su correo y
        clave personalizada.
      </p>
      <p className="auth-hint" style={{ marginTop: '-8px' }}>
        Si un usuario no puede entrar, presiona <strong>Reparar</strong>. El sistema crea o activa su acceso con la clave
        inicial correspondiente.
      </p>

      <div className="total-bar" style={{ marginBottom: '14px' }}>
        <div><span>Usuarios</span><strong>{users.length}</strong></div>
        <div><span>Accesos OK</span><strong>{exitosos}</strong></div>
        <div><span>Fallidos</span><strong>{fallidos}</strong></div>
        <div><span>Sin probar</span><strong>{sinProbar}</strong></div>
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
        <select className="input" style={{ maxWidth: '170px' }} value={viewFilter} onChange={(e) => setViewFilter(e.target.value)}>
          <option value="all">Todos</option>
          <option value="failed">Fallidos</option>
          <option value="ok">Accesos OK</option>
          <option value="untested">Sin probar</option>
        </select>
        <button className="btn btn-outline btn-sm" onClick={exportFailed} disabled={!fallidos}>
          Descargar fallidos
        </button>
        <button className="btn btn-primary btn-sm" onClick={repairFailed} disabled={!fallidos || !!busyUid}>
          Reparar fallidos
        </button>
        <button className="btn btn-primary btn-sm" onClick={repairAll} disabled={!!busyUid}>
          Reparar todos
        </button>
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
                <th>Correo alterno</th>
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
                        type="email"
                        className="input"
                        style={{ maxWidth: '180px' }}
                        placeholder="Correo alterno"
                        value={typedEmails[u.uid] || ''}
                        onChange={(e) => setTypedEmails((p) => ({ ...p, [u.uid]: e.target.value }))}
                      />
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
                        <>
                          <span className="badge badge-activo"><FaCircleCheck /> OK · {r.email}</span>
                          <div className="list-sub">Clave: {r.passwordSource}</div>
                        </>
                      ) : r?.error ? (
                        <>
                          <span className="badge badge-bloqueado"><FaCircleXmark /> {r.error}</span>
                          {r.emailsTried?.length > 0 && (
                            <div className="list-sub" title={r.emailsTried.join(', ')}>
                              Correos probados: {r.emailsTried.join(' / ')}
                            </div>
                          )}
                          {r.passwordSources?.length > 0 && (
                            <div className="list-sub">Claves probadas: {r.passwordSources.join(', ')}</div>
                          )}
                        </>
                      ) : (
                        <span className="auth-hint">Sin probar</span>
                      )}
                    </td>
                    <td>
                      <div className="btn-row btn-row-sm" style={{ flexWrap: 'wrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => runTest(u)} disabled={!!busyUid}>
                          <FaUserCheck /> Probar
                        </button>
                        <button className="btn btn-primary btn-sm" onClick={() => repairOne(u)} disabled={!!busyUid} title={`Clave inicial: ${initialPasswordLabel(u)}`}>
                          Reparar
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
