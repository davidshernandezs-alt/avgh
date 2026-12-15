import { useState, useEffect, useRef } from 'react'
import { FaUsers, FaXmark, FaBuilding, FaUser, FaBan, FaUserSlash, FaLockOpen, FaTrash, FaPen, FaFileExcel, FaUpload, FaFileInvoice, FaReceipt, FaCheck, FaEye } from 'react-icons/fa6'
import { ref, get, set, update } from 'firebase/database'
import { db, DB_ROOT } from '../firebase'
import { useLang } from '../i18n'
import { useAllUsers, useAllCompaniesEmployees, useAllFacturas, setUserEstado, setInscripcionEstado, deleteUserAccount, setUserAffiliation } from '../data/useData'
import { formatDate } from '../components/ActivityCard'
import AdminEditPersonModal from '../components/AdminEditPersonModal'
import AttachmentButtons from '../components/AttachmentButtons'
import { parsearExcelAfiliados, importarAfiliados, descargarPlantillaAfiliados } from '../data/affiliateImport'
import { CURRENCY } from '../config'
import { getMissingProfileFields } from '../utils/profileCompletion'

function clientName(user) {
  const full = `${user?.nombres || ''} ${user?.apellidos || ''}`.trim()
  if (user?.tipoPersona === 'juridico') return user.nombreEmpresa || full || user?.email || '?'
  return full || user?.email || '?'
}

function TypeBadge({ user }) {
  const { t } = useLang()
  const tipo = user?.tipoPersona === 'juridico' ? 'juridico' : 'natural'
  return (
    <span className={`badge badge-type ${tipo === 'juridico' ? 'badge-type-juridico' : ''}`}>
      {tipo === 'juridico' ? <FaBuilding /> : <FaUser />} {t(`admin.memberType.${tipo}`)}
    </span>
  )
}

function StatusBadge({ user }) {
  const { t } = useLang()
  if (user?.bloqueado) return <span className="badge badge-bloqueado"><FaBan /> {t('admin.memberBlocked')}</span>
  if (user?.afiliado === false) return <span className="badge badge-noafiliado"><FaUserSlash /> {t('admin.memberNoAffiliate')}</span>
  return <span className="badge badge-activo">{t('admin.memberActive')}</span>
}

function planLabel(tipo) {
  return tipo === 'corporativo' ? 'Corporativo' : 'Individual'
}

const BILLING_FIELDS = [
  ['rif', 'RIF'],
  ['nombreEmpresa', 'Nombre de la empresa'],
  ['empresa', 'Empresa'],
  ['telefonoEmpresa', 'Teléfono de la empresa'],
  ['direccionFiscal', 'Dirección fiscal'],
  ['direccionOficina', 'Dirección de oficina para envío de factura'],
  ['contactoFacturaNombre', 'Nombre de contacto para recepción de factura'],
  ['contactoFacturaEmail', 'Correo electrónico de contacto'],
  ['responsableNombre', 'Nombre del responsable de la inscripción'],
  ['responsableTelefono', 'Teléfono del responsable de la inscripción'],
  ['comoSeEntero', '¿Cómo se enteró del evento?']
]

const hasBilling = (u) => BILLING_FIELDS.some(([key]) => Boolean(u?.[key]))

function recommendedDuplicate(arr) {
  return [...arr].sort((a, b) => {
    const ma = getMissingProfileFields(a).length
    const mb = getMissingProfileFields(b).length
    if (ma !== mb) return ma - mb
    if (Boolean(a?.codigoAfiliado) !== Boolean(b?.codigoAfiliado)) return a?.codigoAfiliado ? -1 : 1
    return Number(a?.fechaRegistro || 0) - Number(b?.fechaRegistro || 0)
  })[0]
}

function InvoiceBadge({ estado }) {
  const pagada = estado === 'completada'
  return (
    <span className={`badge ${pagada ? 'badge-activo' : estado === 'rechazada' ? 'badge-bloqueado' : 'badge-noafiliado'}`}>
      {pagada ? 'Pagada' : estado === 'rechazada' ? 'Rechazada' : 'Pendiente'}
    </span>
  )
}

export default function AdminMembers() {
  const { t, lang } = useLang()
  const { items, loading, error } = useAllUsers()
  const { employees: allEmployees, loading: loadingEmp } = useAllCompaniesEmployees()
  const { rows: facturasRows } = useAllFacturas()
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('nombre-asc')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(null)
  const [planDraft, setPlanDraft] = useState({})
  const [preview, setPreview] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [updateExisting, setUpdateExisting] = useState(false)
  const [importMsg, setImportMsg] = useState('')
  const [invoiceForm, setInvoiceForm] = useState({ concepto: '', monto: '', metodo: 'transfer' })
  const [invoiceMsg, setInvoiceMsg] = useState('')
  const [employeeDetail, setEmployeeDetail] = useState(null)
  const [codeCfg, setCodeCfg] = useState({ prefijo: 'AVGH-', siguiente: 1 })
  const [codeMsg, setCodeMsg] = useState('')
  const [affModal, setAffModal] = useState(null) // { member, mode }
  const [affForm, setAffForm] = useState({})
  const [affMsg, setAffMsg] = useState('')
  const [showDuplicates, setShowDuplicates] = useState(false)
  const [keepByGroup, setKeepByGroup] = useState({})
  const [dupMsg, setDupMsg] = useState('')
  const fileInputRef = useRef(null)
  const PAGE_SIZE = 9

  const members = items.filter((u) => u.rol !== 'admin')
  const missingByUid = Object.fromEntries(members.map((u) => [u.uid, getMissingProfileFields(u)]))
  const membersWithMissing = members.filter((u) => (missingByUid[u.uid] || []).length > 0)
  const duplicateGroups = (() => {
    const map = new Map()
    members.forEach((u) => {
      const keys = []
      const dni = String(u?.dni || u?.cedula || '').replace(/\D/g, '')
      const rif = String(u?.rif || '').replace(/\D/g, '')
      const email = String(u?.email || '').trim().toLowerCase()
      if (dni) keys.push(`dni:${dni}`)
      if (rif) keys.push(`rif:${rif}`)
      if (email && !email.endsWith('@avgh.local')) keys.push(`email:${email}`)
      keys.forEach((k) => {
        if (!map.has(k)) map.set(k, [])
        map.get(k).push(u)
      })
    })
    const seen = new Set()
    return Array.from(map.entries())
      .filter(([, arr]) => arr.length > 1)
      .map(([key, arr]) => ({ key, arr }))
      .filter((g) => {
        const signature = g.arr.map((u) => u.uid).sort().join('|')
        if (seen.has(signature)) return false
        seen.add(signature)
        return true
      })
  })()
  const list = members.filter((u) => {
    const matchTipo =
      filter === 'all' ? true :
      filter === 'incompletos' ? (missingByUid[u.uid] || []).length > 0 :
      (u.tipoPersona || 'natural') === filter
    const texto = [
      clientName(u),
      u.nombres,
      u.apellidos,
      u.nombreEmpresa,
      u.empresa,
      u.email,
      u.authEmail,
      u.dni,
      u.cedula,
      u.rif,
      u.codigoAfiliado
    ].filter(Boolean).join(' ').toLowerCase()
    return matchTipo && texto.includes(search.toLowerCase())
  })
  list.sort((a, b) => {
    if (sortBy === 'nombre-desc') return clientName(b).localeCompare(clientName(a), 'es')
    if (sortBy === 'recientes') return (b.fechaRegistro || 0) - (a.fechaRegistro || 0)
    return clientName(a).localeCompare(clientName(b), 'es')
  })

  useEffect(() => { setPage(1) }, [filter, search, sortBy])

  useEffect(() => {
    let active = true
    get(ref(db, `${DB_ROOT}/config/codigosAfiliados`))
      .then((snap) => { if (active && snap.val()) setCodeCfg((c) => ({ ...c, ...snap.val() })) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const saveCodeCfg = async () => {
    try {
      await set(ref(db, `${DB_ROOT}/config/codigosAfiliados`), {
        prefijo: String(codeCfg.prefijo || '').toUpperCase(),
        siguiente: Math.max(1, Number(codeCfg.siguiente) || 1)
      })
      setCodeMsg('✅ Secuencia guardada.')
    } catch {
      setCodeMsg('❌ No se pudo guardar la secuencia.')
    }
  }

  const assignCode = async (uid) => {
    const numero = Math.max(1, Number(codeCfg.siguiente) || 1)
    const codigo = `${String(codeCfg.prefijo || '').toUpperCase()}${String(numero).padStart(4, '0')}`
    setBusy(uid)
    try {
      await setUserEstado(uid, { codigoAfiliado: codigo })
      const next = { ...codeCfg, siguiente: numero + 1 }
      setCodeCfg(next)
      await set(ref(db, `${DB_ROOT}/config/codigosAfiliados`), {
        prefijo: String(next.prefijo || '').toUpperCase(),
        siguiente: next.siguiente
      })
      setCodeMsg(`✅ Código ${codigo} asignado.`)
    } catch {
      window.alert(t('admin.errorSave') || 'Error')
    } finally {
      setBusy(null)
    }
  }

  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pageItems = list.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const row = selected ? members.find((m) => m.uid === selected) : null

  const facturasDe = (u) => {
    if (!u) return []
    const legacyUid = u.dni ? `emp_${String(u.dni).replace(/\D/g, '')}` : ''
    return facturasRows.filter((r) => r.uid === u.uid || (legacyUid && r.uid === legacyUid))
  }

  const employeeFacturas = (emp) => {
    const digits = String(emp?.dni || '').replace(/\D/g, '')
    const user = items.find((u) => String(u?.dni || u?.cedula || '').replace(/\D/g, '') === digits)
    const uid = user?.uid || `emp_${digits}`
    return facturasRows.filter((r) => r.uid === uid)
  }

  const validateFactura = async (r) => {
    if (!window.confirm(`¿Validar la factura ${r.factura?.numero || ''} como pagada?`)) return
    setBusy(r.uid)
    setInvoiceMsg('')
    try {
      if (r.actividadId) {
        await setInscripcionEstado({ uid: r.uid, actividadId: r.actividadId, estado: 'confirmada', confirmarPago: true })
      } else {
        await update(ref(db, `${DB_ROOT}/facturas/${r.uid}/${r.facturaId}`), {
          estado: 'completada',
          validadaFecha: Date.now(),
          validadaPor: 'admin'
        })
      }
      setInvoiceMsg('✅ Factura validada como pagada.')
    } catch {
      setInvoiceMsg('❌ No se pudo validar la factura.')
    } finally {
      setBusy(null)
    }
  }

  const emitFactura = async (u) => {
    const monto = Number(invoiceForm.monto)
    if (!invoiceForm.concepto.trim() || !(monto > 0)) {
      setInvoiceMsg('⚠️ Indica el concepto y un monto mayor a cero.')
      return
    }
    const facturaId = `FAC_${Math.random().toString(36).substring(2, 9)}`
    const numero = `FAC-${new Date().getFullYear()}-${facturaId.slice(4).toUpperCase()}`
    setBusy(u.uid)
    setInvoiceMsg('')
    try {
      const facturacion = {}
      BILLING_FIELDS.forEach(([key]) => { if (u[key]) facturacion[key] = u[key] })
      await set(ref(db, `${DB_ROOT}/facturas/${u.uid}/${facturaId}`), {
        numero,
        concepto: invoiceForm.concepto.trim(),
        monto,
        fecha: Date.now(),
        metodo: invoiceForm.metodo,
        estado: 'completada',
        validadaFecha: Date.now(),
        emitidaPor: 'admin',
        afiliado: u.afiliado === true,
        planAfiliacion: u.tipoAfiliacion || '',
        facturacion
      })
      setInvoiceMsg(`✅ Factura ${numero} emitida correctamente.`)
      setInvoiceForm({ concepto: '', monto: '', metodo: 'transfer' })
    } catch {
      setInvoiceMsg('❌ No se pudo emitir la factura.')
    } finally {
      setBusy(null)
    }
  }

  const removeUser = async (uid) => {
    if (!window.confirm(t('admin.confirmDeleteUser') || '¿Estás seguro de eliminar permanentemente a este afiliado y todos sus datos e inscripciones?')) return
    setBusy(uid)
    try {
      await deleteUserAccount(uid)
      setSelected(null)
    } catch {
      window.alert(t('admin.errorSave') || 'Error')
    } finally {
      setBusy(null)
    }
  }

  const deleteDuplicateGroup = async (g) => {
    const keepUid = keepByGroup[g.key] || recommendedDuplicate(g.arr)?.uid
    const keep = g.arr.find((u) => u.uid === keepUid)
    const toDelete = g.arr.filter((u) => u.uid !== keepUid)
    if (!keep || !toDelete.length) {
      setDupMsg('⚠️ Selecciona qué registro deseas conservar.')
      return
    }
    if (!window.confirm(`Se conservará: ${clientName(keep)}.\nSe eliminarán ${toDelete.length} duplicado(s): ${toDelete.map(clientName).join(', ')}.\n\nEsto también elimina sus inscripciones y facturas. ¿Continuar?`)) return
    setBusy('duplicates')
    setDupMsg('')
    try {
      for (const u of toDelete) await deleteUserAccount(u.uid)
      setDupMsg(`✅ Eliminados ${toDelete.length} duplicado(s). Se conservó ${clientName(keep)}.`)
      setKeepByGroup((p) => ({ ...p, [g.key]: keepUid }))
    } catch {
      setDupMsg('❌ No se pudieron eliminar los duplicados.')
    } finally {
      setBusy(null)
    }
  }

  const run = async (uid, confirmKey, fields) => {
    if (!window.confirm(t(confirmKey))) return
    setBusy(uid)
    try {
      await setUserEstado(uid, fields)
    } catch {
      window.alert(t('admin.errorSave') || 'Error')
    } finally {
      setBusy(null)
    }
  }

  const handlePreviewExcel = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    setImportMsg('')
    try {
      const arrayBuffer = await file.arrayBuffer()
      const { people, porHoja } = parsearExcelAfiliados({ arrayBuffer })
      if (!people.length) {
        setImportMsg('No se encontraron registros válidos (nombre/razón social + cédula o RIF).')
        setPreview(null)
      } else {
        setPreview({ people, porHoja, arrayBuffer })
      }
    } catch {
      setImportMsg('No se pudo leer el archivo. Verifica que sea un Excel válido.')
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const confirmarImportacion = async () => {
    if (!preview) return
    setUploading(true)
    setImportMsg('Importando afiliados...')
    try {
      const result = await importarAfiliados({ arrayBuffer: preview.arrayBuffer, actualizarExistentes: updateExisting })
      const partes = [`Creados: ${result.created.length}`]
      if (result.actualizados.length) partes.push(`Actualizados: ${result.actualizados.length}`)
      if (result.omitidos.length) partes.push(`Omitidos (ya existían): ${result.omitidos.length}`)
      if (result.errores.length) partes.push(`Errores: ${result.errores.length}`)
      setImportMsg(`✅ Importación terminada. ${partes.join(' · ')}`)
      setPreview(null)
    } catch (err) {
      setImportMsg(`Error: ${err?.message || 'No se pudo completar la importación.'}`)
    } finally {
      setUploading(false)
    }
  }

  const planFor = (uid, fallback = 'individual') => planDraft[uid] || fallback || 'individual'

  const makeAffiliate = async (member) => {
    const plan = planFor(member.uid, member.tipoAfiliacion)
    if (!window.confirm(`¿Convertir a ${clientName(member)} en afiliado ${planLabel(plan).toLowerCase()}?`)) return
    setBusy(member.uid)
    try {
      await setUserEstado(member.uid, {
        afiliado: true,
        tipoAfiliacion: plan,
        planAfiliacion: plan,
        afiliadoDesde: Date.now(),
        onboardingCompleted: true
      })
    } catch {
      window.alert(t('admin.errorSave') || 'Error')
    } finally {
      setBusy(null)
    }
  }

  const changePlan = async (member) => {
    const plan = planFor(member.uid, member.tipoAfiliacion)
    setBusy(member.uid)
    try {
      await setUserEstado(member.uid, {
        afiliado: true,
        tipoAfiliacion: plan,
        planAfiliacion: plan
      })
    } catch {
      window.alert(t('admin.errorSave') || 'Error')
    } finally {
      setBusy(null)
    }
  }

  if (error) return <div className="empty empty-error"><p>{t('cat.error')}</p></div>

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <FaUsers />
          <h3>{t('admin.membersTitle')}</h3>
        </div>

        {membersWithMissing.length > 0 && (
          <div style={{ marginBottom: '14px', padding: '12px 14px', border: '1px solid #fde68a', borderLeft: '4px solid #f59e0b', borderRadius: '10px', background: '#fffbeb', color: '#92400e' }}>
            <strong>👋 Hay {membersWithMissing.length} afiliado(s) con datos pendientes por actualizar.</strong>
            <div style={{ fontSize: '13px', marginTop: '4px' }}>Puedes revisar sus fichas y completar la información faltante cuando sea posible.</div>
          </div>
        )}

        {duplicateGroups.length > 0 && (
          <div style={{ marginBottom: '14px', padding: '12px 14px', border: '1px solid #fca5a5', borderLeft: '4px solid #ef4444', borderRadius: '10px', background: '#fef2f2', color: '#7f1d1d' }}>
            <strong>⚠️ Se detectaron {duplicateGroups.length} posible(s) duplicado(s) (misma cédula/RIF/correo).</strong>
            <div style={{ fontSize: '13px', marginTop: '4px' }}>Revisa estos registros antes de eliminar. Puedes conservar el correcto y borrar los demás desde “Gestionar duplicados”.</div>
            <div style={{ marginTop: '8px' }}>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setShowDuplicates((v) => !v)}
              >
                {showDuplicates ? 'Ocultar duplicados' : 'Gestionar duplicados'}
              </button>
            </div>
            <ul style={{ margin: '8px 0 0', paddingLeft: '18px', fontSize: '13px' }}>
              {duplicateGroups.slice(0, 6).map((g) => (
                <li key={g.key}>
                  {g.key.replace('dni:', 'Cédula: ').replace('rif:', 'RIF: ').replace('email:', 'Correo: ')} — {g.arr.map((u) => clientName(u)).join(' / ')}
                </li>
              ))}
              {duplicateGroups.length > 6 && <li>y {duplicateGroups.length - 6} más...</li>}
            </ul>
          </div>
        )}

        {showDuplicates && duplicateGroups.length > 0 && (
          <div style={{ marginBottom: '14px', border: '1px solid #fca5a5', borderRadius: '10px', padding: '12px', background: '#fff' }}>
            <h4 style={{ fontSize: '14px', marginBottom: '6px' }}>Duplicados detectados</h4>
            {dupMsg && <p className="form-success">{dupMsg}</p>}
            {duplicateGroups.map((g) => {
              const recommended = recommendedDuplicate(g.arr)?.uid
              const keepUid = keepByGroup[g.key] || recommended
              return (
                <div key={g.key} style={{ borderTop: '1px solid #eee', padding: '10px 0' }}>
                  <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '6px' }}>
                    {g.key.replace('dni:', 'Cédula: ').replace('rif:', 'RIF: ').replace('email:', 'Correo: ')}
                    {recommended && <span className="badge badge-activo" style={{ marginLeft: '6px' }}>Recomendado</span>}
                  </div>
                  {g.arr.map((u) => (
                    <label key={u.uid} style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px', padding: '3px 0' }}>
                      <input
                        type="radio"
                        name={`dup-${g.key}`}
                        checked={keepUid === u.uid}
                        onChange={() => setKeepByGroup((p) => ({ ...p, [g.key]: u.uid }))}
                      />
                      <span><strong>{clientName(u)}</strong> · {u.email || 'sin correo'} · {u.dni || u.cedula || u.rif || ''} {u.fechaRegistro ? `· ${formatDate(u.fechaRegistro, lang)}` : ''}</span>
                    </label>
                  ))}
                  <button
                    className="btn btn-danger-outline btn-sm"
                    style={{ marginTop: '8px' }}
                    disabled={busy === 'duplicates'}
                    onClick={() => deleteDuplicateGroup(g)}
                  >
                    <FaTrash /> Eliminar duplicados de este grupo
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <div className="radio-group filter-tipo">
          {[
            { id: 'all', label: t('admin.membersFilter.all') },
            { id: 'natural', label: t('admin.membersFilter.natural') },
            { id: 'juridico', label: t('admin.membersFilter.juridico') },
            { id: 'incompletos', label: `Faltan datos (${membersWithMissing.length})` }
          ].map((f) => (
            <label key={f.id} className={`radio-card ${filter === f.id ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="memberFilter"
                value={f.id}
                checked={filter === f.id}
                onChange={() => setFilter(f.id)}
              />
              <span>{f.label}</span>
            </label>
          ))}
        </div>

        <input
          type="text"
          className="input"
          style={{ marginBottom: '14px', maxWidth: '420px' }}
          placeholder="Buscar por nombre, empresa, correo o cédula..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="input"
          style={{ marginBottom: '14px', maxWidth: '220px' }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          aria-label="Ordenar afiliados"
        >
          <option value="nombre-asc">Orden: Nombre A-Z</option>
          <option value="nombre-desc">Orden: Nombre Z-A</option>
          <option value="recientes">Orden: Más recientes</option>
        </select>

        <div className="code-sequence">
          <strong>Secuencia de códigos de afiliado</strong>
          <div className="btn-row" style={{ flexWrap: 'wrap', marginTop: '6px' }}>
            <label className="field-label">
              <span>Prefijo</span>
              <input
                className="input"
                style={{ maxWidth: '120px' }}
                value={codeCfg.prefijo}
                onChange={(e) => setCodeCfg((c) => ({ ...c, prefijo: e.target.value }))}
              />
            </label>
            <label className="field-label">
              <span>Próximo número</span>
              <input
                type="number"
                min="1"
                className="input"
                style={{ maxWidth: '110px' }}
                value={codeCfg.siguiente}
                onChange={(e) => setCodeCfg((c) => ({ ...c, siguiente: e.target.value }))}
              />
            </label>
            <button type="button" className="btn btn-outline btn-sm" onClick={saveCodeCfg}>Guardar secuencia</button>
          </div>
          {(codeMsg || codeCfg.siguiente) && <p className="auth-hint">{codeMsg || `Próximo código: ${String(codeCfg.prefijo || '').toUpperCase()}${String(codeCfg.siguiente).padStart(4, '0')}`}</p>}
        </div>

        <div className="btn-row" style={{ marginBottom: '14px', flexWrap: 'wrap' }}>
          <button className="btn btn-outline btn-sm" onClick={descargarPlantillaAfiliados}>
            <FaFileExcel /> Descargar plantilla
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
            <FaUpload /> {uploading ? 'Procesando...' : 'Cargar registros desde Excel'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden-input"
            onChange={handlePreviewExcel}
          />
          <label className="checkbox" style={{ margin: 0, fontSize: '13px' }}>
            <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdateExisting(e.target.checked)} />
            <span>Actualizar los que ya existan</span>
          </label>
        </div>

        {importMsg && (
          <p className={importMsg.startsWith('✅') ? 'form-success' : 'form-error'} style={{ marginBottom: '14px' }}>
            {importMsg}
          </p>
        )}

        {preview && (
          <div style={{ border: '1px solid var(--border)', borderRadius: '8px', padding: '12px', marginBottom: '16px' }}>
            <h4 style={{ fontSize: '14px', marginBottom: '8px' }}>
              Vista previa: {preview.people.length} afiliado(s)
            </h4>
            <div style={{ overflowX: 'auto' }}>
              <table className="table" style={{ width: '100%', fontSize: '12px' }}>
                <thead>
                  <tr>
                    <th>Nombre / Razón social</th>
                    <th>Cédula / RIF</th>
                    <th>Tipo</th>
                    <th>Plan</th>
                    <th>Correo</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.people.slice(0, 8).map((p, i) => (
                    <tr key={i}>
                      <td>{p.nombres} {p.apellidos}</td>
                      <td>{p.dni || p.rif || '—'}</td>
                      <td>{p.tipoPersona === 'juridico' ? 'Jurídico' : 'Natural'}</td>
                      <td>{p.afiliado ? (p.plan === 'corporativo' ? 'Corporativo' : 'Individual') : 'Sin plan'}</td>
                      <td>{p.email || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="btn-row" style={{ marginTop: '10px' }}>
              <button className="btn btn-primary btn-sm" onClick={confirmarImportacion} disabled={uploading}>
                {uploading ? 'Importando...' : '✅ Confirmar e importar'}
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => setPreview(null)} disabled={uploading}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="loading">{t('cat.loading')}</div>
        ) : list.length === 0 ? (
          <div className="panel-empty"><p>{t('admin.membersEmpty')}</p></div>
        ) : (
          <div className="members-grid">
            {pageItems.map((u) => (
              <div className="member-card" key={u.uid}>
                <div className="member-card-head">
                  <div className="admin-student">
                    {u.foto ? (
                      <img src={u.foto} alt="" className="admin-thumb" />
                    ) : (
                      <span className="admin-thumb admin-thumb-initial">{clientName(u).charAt(0)}</span>
                    )}
                    <div>
                      <strong>{clientName(u)}</strong>
                      <span className="list-sub">{u.nombres} {u.apellidos}</span>
                    </div>
                  </div>
                  <StatusBadge user={u} />
                </div>

                <div className="member-card-meta">
                  <div><span>{t('home.email')}:</span> {u.email || t('admin.notProvided')}</div>
                  <div><span>{t('profile.personType')}:</span> <TypeBadge user={u} /></div>
                  <div>
                    <span>Plan:</span>{' '}
                    {u.afiliado === false
                      ? <span className="badge badge-noafiliado">Sin plan</span>
                      : <span className="badge badge-type">{planLabel(u.tipoAfiliacion)}</span>}
                  </div>
                  <div><span>{t('admin.memberSince')}:</span> {formatDate(u.fechaRegistro, lang)}</div>
                  {u.codigoAfiliado && <div><span>Código afiliado:</span> <strong>{u.codigoAfiliado}</strong></div>}
                  {(missingByUid[u.uid] || []).length > 0 && (
                    <div><span>Datos:</span> <span className="badge badge-pendiente" title={(missingByUid[u.uid] || []).join(', ')}>Faltan {(missingByUid[u.uid] || []).length} dato(s)</span></div>
                  )}
                </div>

                <div className="member-actions">
                  <button className="btn btn-outline btn-sm" onClick={() => setSelected(u.uid)}>
                    {t('admin.view')}
                  </button>
                  <button className="btn btn-outline btn-sm" onClick={() => setEditing(u)} title="Editar datos del afiliado">
                    <FaPen /> Editar
                  </button>
                  {u.afiliado === false ? (
                    <>
                      <select
                        className="input"
                        style={{ maxWidth: '130px' }}
                        value={planFor(u.uid, u.tipoAfiliacion)}
                        onChange={(event) => setPlanDraft((prev) => ({ ...prev, [u.uid]: event.target.value }))}
                        aria-label="Plan de afiliación"
                      >
                        <option value="individual">Individual</option>
                        <option value="corporativo">Corporativo</option>
                      </select>
                      <button className="btn btn-outline btn-sm" disabled={busy === u.uid} onClick={() => makeAffiliate(u)}>
                        Hacer afiliado
                      </button>
                    </>
                  ) : (
                    <>
                      {!u.codigoAfiliado && (
                        <button
                          className="btn btn-outline btn-sm"
                          disabled={busy === u.uid}
                          onClick={() => assignCode(u.uid)}
                        >
                          Asignar código
                        </button>
                      )}
                      <button
                        className="btn btn-outline btn-sm"
                        disabled={busy === u.uid}
                        onClick={() => run(u.uid, 'admin.confirmDeaffiliate', { afiliado: false, tipoAfiliacion: null, planAfiliacion: null, afiliadoDesde: null })}
                      >
                        <FaUserSlash /> {t('admin.deaffiliateMember')}
                      </button>
                    </>
                  )}
                  <button
                    className={`btn btn-sm ${u.bloqueado ? 'btn-outline' : 'btn-danger-outline'}`}
                    disabled={busy === u.uid}
                    onClick={() => u.bloqueado
                      ? run(u.uid, 'admin.confirmUnblock', { bloqueado: false })
                      : run(u.uid, 'admin.confirmBlock', { bloqueado: true, bloqueadoFecha: Date.now() })}
                  >
                    {u.bloqueado ? <FaLockOpen /> : <FaBan />}
                    {u.bloqueado ? t('admin.unblockMember') : t('admin.blockMember')}
                  </button>
                  <button className="btn btn-danger btn-sm" disabled={busy === u.uid} onClick={() => removeUser(u.uid)} title={t('admin.deleteMember') || 'Eliminar'}>
                    <FaTrash />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && list.length > 0 && (
          <div className="members-pagination">
            <button className="btn btn-outline btn-sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}>
              ← Anterior
            </button>
            <span>Página {currentPage} de {totalPages} · {list.length} afiliados</span>
            <button className="btn btn-outline btn-sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}>
              Siguiente →
            </button>
          </div>
        )}
      </section>

      {row && (
        <div className="qr-modal-backdrop admin-review-backdrop" onClick={() => setSelected(null)}>
          <section className="panel admin-detail" onClick={(e) => e.stopPropagation()}>
            <div className="admin-detail-head">
            <h3>{t('admin.view')} — {clientName(row)}</h3>
            <button className="btn-icon" onClick={() => setSelected(null)} aria-label={t('admin.close')}>
              <FaXmark />
            </button>
          </div>

          <div className="admin-grid">
            <div className="admin-section">
              <h4>{t('profile.personType')}</h4>
              <TypeBadge user={row} />
              <div className="admin-student">
                {row.foto ? (
                  <img src={row.foto} alt="" className="admin-thumb admin-thumb-lg" />
                ) : (
                  <span className="admin-thumb admin-thumb-initial admin-thumb-lg">
                    {`${row.nombres?.[0] || '?'}${row.apellidos?.[0] || ''}`.toUpperCase()}
                  </span>
                )}
              </div>
              {getMissingProfileFields(row).length > 0 && (
                <div style={{ margin: '10px 0', padding: '10px 12px', border: '1px solid #fde68a', borderLeft: '4px solid #f59e0b', borderRadius: '10px', background: '#fffbeb', color: '#92400e' }}>
                  <strong>Datos pendientes por actualizar</strong>
                  <div style={{ fontSize: '13px', marginTop: '4px' }}>
                    Falta completar: {getMissingProfileFields(row).join(', ')}.
                  </div>
                </div>
              )}

              <ul className="admin-list">
                <li><strong>{t('admin.memberStatus')}:</strong> <StatusBadge user={row} /></li>
                <li>
                  <strong>Plan de afiliación:</strong>{' '}
                  {row.afiliado === false ? 'Sin plan' : planLabel(row.tipoAfiliacion)}
                </li>
                {row.afiliadoDesde && (
                  <li><strong>Afiliado desde:</strong> {formatDate(row.afiliadoDesde, lang)}</li>
                )}
                <li><strong>{t('home.email')}:</strong> {row.email || t('admin.notProvided')}</li>
                {row.telefonoCelular && <li><strong>{t('home.telefonoCelular')}:</strong> {row.telefonoCelular}</li>}
                {row.telefono && <li><strong>{t('home.phone')}:</strong> {row.telefono}</li>}
                {row.cedula && <li><strong>{t('home.cedula')}:</strong> {row.cedula}</li>}
                {row.dni && <li><strong>{t('profile.dni')}:</strong> {row.dni}</li>}
                {row.edad && <li><strong>{t('profile.age')}:</strong> {row.edad}</li>}
                {row.sexo && <li><strong>{t('profile.sex')}:</strong> {t(`profile.sex.${row.sexo}`)}</li>}
                {row.codigoAfiliado && <li><strong>Código de afiliado:</strong> <strong>{row.codigoAfiliado}</strong></li>}
                {row.bloqueado && <li><strong>Estado:</strong> <span className="badge badge-bloqueado">Bloqueado</span></li>}
                {row.empresa && <li><strong>Empresa:</strong> {row.empresa}</li>}
                {row.direccionHabitacion && <li><strong>Dirección de habitación:</strong> {row.direccionHabitacion}</li>}
                {row.ciudad && <li><strong>Ciudad:</strong> {row.ciudad}</li>}
                {row.estado && <li><strong>Estado / Región:</strong> {row.estado}</li>}
                {row.solicitudAfiliacion && (
                  <li>
                    <strong>Solicitud de afiliación:</strong> {row.solicitudAfiliacion.estado || '—'}
                    {' · '}{formatDate(row.solicitudAfiliacion.fecha, lang)}
                    {row.solicitudAfiliacion.nota ? ` · Nota: ${row.solicitudAfiliacion.nota}` : ''}
                  </li>
                )}
                {row.datosEmpresaSincronizados && <li><strong>Datos de empresa:</strong> sincronizados con la empresa</li>}
              </ul>
            </div>

            {(row.tipoPersona === 'juridico' || (row.afiliado && row.tipoAfiliacion === 'corporativo')) && (
              <div className="admin-section">
                <h4>{t('home.companyData')}</h4>
                <ul className="admin-list">
                  <li><strong>{t('home.rif')}:</strong> {row.rif || t('admin.notProvided')}</li>
                  <li><strong>{t('home.nombreEmpresa')}:</strong> {row.nombreEmpresa || t('admin.notProvided')}</li>
                  <li><strong>{t('home.cargo')}:</strong> {row.cargo || t('admin.notProvided')}</li>
                  <li><strong>{t('home.telefonoEmpresa')}:</strong> {row.telefonoEmpresa || t('admin.notProvided')}</li>
                  <li><strong>{t('home.direccionFiscal')}:</strong> {row.direccionFiscal || t('admin.notProvided')}</li>
                  <li><strong>{t('home.direccionOficina')}:</strong> {row.direccionOficina || t('admin.notProvided')}</li>
                  <li><strong>{t('home.contactoFacturaNombre')}:</strong> {row.contactoFacturaNombre || t('admin.notProvided')}</li>
                  <li><strong>{t('home.contactoFacturaEmail')}:</strong> {row.contactoFacturaEmail || t('admin.notProvided')}</li>
                  <li><strong>{t('home.responsableNombre')}:</strong> {row.responsableNombre || t('admin.notProvided')}</li>
                  <li><strong>{t('home.responsableTelefono')}:</strong> {row.responsableTelefono || t('admin.notProvided')}</li>
                  <li><strong>{t('home.comoSeEntero')}:</strong> {row.comoSeEntero ? t(`home.comoSeEntero.${row.comoSeEntero}`) : t('admin.notProvided')}</li>
                </ul>

                {/* Mostrar empleados cargados por esta empresa en un acordeón/desplegable */}
                <details style={{ marginTop: '20px', background: 'var(--bg-muted)', padding: '12px', borderRadius: '8px', cursor: 'pointer' }}>
                  <summary style={{ fontWeight: 600, outline: 'none' }}>
                    Empleados Registrados ({allEmployees.filter((e) => e.companyUid === row.uid).length})
                  </summary>
                  {allEmployees.filter((e) => e.companyUid === row.uid).length === 0 ? (
                    <p className="list-sub" style={{ marginTop: '10px' }}>No hay empleados registrados en la plantilla de esta empresa.</p>
                  ) : (
                    <ul className="admin-list" style={{ marginTop: '10px' }}>
                      {allEmployees
                        .filter((e) => e.companyUid === row.uid)
                        .map((emp) => (
                          <li key={emp.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center' }}>
                              <div>
                                <strong>{emp.nombres} {emp.apellidos}</strong><br />
                                <small>Cédula: {emp.dni} · Cargo: {emp.cargo || 'N/D'} · Email: {emp.email || 'N/D'}</small>
                                {(emp.rif || emp.direccionFiscal || emp.contactoFacturaNombre) && (
                                  <small style={{ display: 'block', marginTop: '4px' }}>
                                    RIF: {emp.rif || 'N/D'} · Dir. fiscal: {emp.direccionFiscal || 'N/D'} · Contacto factura: {emp.contactoFacturaNombre || 'N/D'}
                                  </small>
                                )}
                                {emp.sincronizadoFecha && <small style={{ display: 'block' }}>Sincronizado: {formatDate(emp.sincronizadoFecha, lang)}</small>}
                              </div>
                              <button className="btn btn-outline btn-sm" onClick={() => setEmployeeDetail(emp)}>
                                <FaEye /> Ver
                              </button>
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}
                </details>
              </div>
            )}

            {!((row.tipoPersona === 'juridico' || (row.afiliado && row.tipoAfiliacion === 'corporativo'))) && hasBilling(row) && (
              <div className="admin-section">
                <h4>Datos de facturación</h4>
                <ul className="admin-list">
                  {BILLING_FIELDS.filter(([key]) => Boolean(row[key])).map(([key, label]) => (
                    <li key={key}><strong>{label}:</strong> {key === 'comoSeEntero' && t(`home.comoSeEntero.${row[key]}`).startsWith('home.') ? row[key] : (key === 'comoSeEntero' ? t(`home.comoSeEntero.${row[key]}`) : row[key])}</li>
                  ))}
                  {row.datosEmpresaSincronizados && <li><strong>Origen:</strong> sincronizado desde la empresa</li>}
                </ul>
              </div>
            )}

            <div className="admin-section">
              <h4><FaFileInvoice /> Facturas y pagos</h4>
              {facturasDe(row).length === 0 ? (
                <p className="list-sub">No hay facturas registradas para este afiliado.</p>
              ) : (
                <ul className="admin-list">
                  {facturasDe(row).map((r) => {
                    const comprobante = r.factura?.comprobante
                    const href = typeof comprobante === 'string' && (comprobante.startsWith('data:') || /^https?:\/\//.test(comprobante)) ? comprobante : ''
                    const concepto = typeof r.factura?.concepto === 'object'
                      ? (r.factura.concepto[lang] || r.factura.concepto.es || '')
                      : (r.factura?.concepto || '')
                    return (
                      <li key={r.facturaId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <div>
                            <strong>{r.factura?.numero || r.facturaId}</strong><br />
                            <small>{formatDate(r.factura?.fecha, lang)} · {concepto || '—'} · {CURRENCY}{Number(r.factura?.monto || 0).toFixed(2)}</small>
                          </div>
                          <div className="member-actions">
                            <InvoiceBadge estado={r.factura?.estado} />
                            {href && (
                              <AttachmentButtons value={comprobante} label="Ver comprobante" fallbackName="comprobante" />
                            )}
                            {r.factura?.estado !== 'completada' && (
                              <button className="btn btn-outline btn-sm" onClick={() => validateFactura(r)} disabled={busy === r.uid}>
                                <FaCheck /> Validar
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}

              <div className="field-row" style={{ marginTop: '12px' }}>
                <label className="field-label">
                  <span>Concepto de la nueva factura</span>
                  <input
                    className="input"
                    value={invoiceForm.concepto}
                    onChange={(e) => setInvoiceForm((f) => ({ ...f, concepto: e.target.value }))}
                    placeholder="Ej. Afiliación corporativa 2026"
                  />
                </label>
                <label className="field-label">
                  <span>Monto</span>
                  <input
                    className="input"
                    type="number"
                    min="0"
                    value={invoiceForm.monto}
                    onChange={(e) => setInvoiceForm((f) => ({ ...f, monto: e.target.value }))}
                  />
                </label>
                <label className="field-label">
                  <span>Método de pago</span>
                  <select
                    className="input"
                    value={invoiceForm.metodo}
                    onChange={(e) => setInvoiceForm((f) => ({ ...f, metodo: e.target.value }))}
                  >
                    <option value="transfer">Transferencia</option>
                    <option value="cash">Efectivo</option>
                    <option value="mobile">Pago móvil</option>
                    <option value="card">Tarjeta</option>
                  </select>
                </label>
              </div>
              {invoiceMsg && <p className="form-success">{invoiceMsg}</p>}
              <button className="btn btn-outline btn-sm" style={{ marginTop: '10px' }} onClick={() => emitFactura(row)} disabled={busy === row.uid}>
                <FaFileInvoice /> Emitir factura
              </button>
            </div>

            <div className="admin-section">
              <h4>Registro</h4>
              <ul className="admin-list">
                <li><strong>{t('admin.memberSince')}:</strong> {formatDate(row.fechaRegistro, lang)}</li>
              </ul>
              <div className="member-actions">
                <button className="btn btn-outline" onClick={() => setEditing(row)}>
                  <FaPen /> Editar datos
                </button>
                <select
                  className="input"
                  style={{ maxWidth: '140px' }}
                  value={planFor(row.uid, row.tipoAfiliacion)}
                  onChange={(event) =>
                    setPlanDraft((prev) => ({ ...prev, [row.uid]: event.target.value }))
                  }
                  aria-label="Plan de afiliación"
                >
                  <option value="individual">Individual</option>
                  <option value="corporativo">Corporativo</option>
                </select>
                {row.afiliado === false ? (
                  <button
                    className="btn btn-outline"
                    disabled={busy === row.uid}
                    onClick={() => makeAffiliate(row)}
                  >
                    Hacer afiliado
                  </button>
                ) : (
                  <button
                    className="btn btn-outline"
                    disabled={busy === row.uid}
                    onClick={() => changePlan(row)}
                  >
                    Actualizar plan
                  </button>
                )}
                <button
                  className={`btn ${row.bloqueado ? 'btn-outline' : 'btn-danger'}`}
                  disabled={busy === row.uid}
                  onClick={() =>
                    row.bloqueado
                      ? run(row.uid, 'admin.confirmUnblock', { bloqueado: false })
                      : run(row.uid, 'admin.confirmBlock', { bloqueado: true, bloqueadoFecha: Date.now() })
                  }
                >
                  {row.bloqueado ? <FaLockOpen /> : <FaBan />}
                  {row.bloqueado ? t('admin.unblockMember') : t('admin.blockMember')}
                </button>
                <button
                  className="btn btn-danger"
                  disabled={busy === row.uid}
                  onClick={() => removeUser(row.uid)}
                >
                  <FaTrash /> {t('admin.deleteMember') || 'Eliminar Afiliado'}
                </button>
              </div>
            </div>
          </div>
          </section>
        </div>
      )}

      {employeeDetail && (
        <div className="qr-modal-backdrop admin-review-backdrop" onClick={() => setEmployeeDetail(null)}>
          <section className="panel admin-detail" onClick={(e) => e.stopPropagation()}>
            <div className="admin-detail-head">
              <h3>Ver — {employeeDetail.nombres} {employeeDetail.apellidos}</h3>
              <button className="btn-icon" onClick={() => setEmployeeDetail(null)} aria-label={t('admin.close')}>
                <FaXmark />
              </button>
            </div>
            <div className="admin-grid">
              <div className="admin-section">
                <h4>Datos del empleado</h4>
                <ul className="admin-list">
                  <li><strong>Cédula / DNI:</strong> {employeeDetail.dni || t('admin.notProvided')}</li>
                  <li><strong>Nombres:</strong> {employeeDetail.nombres || t('admin.notProvided')}</li>
                  <li><strong>Apellidos:</strong> {employeeDetail.apellidos || t('admin.notProvided')}</li>
                  <li><strong>Correo:</strong> {employeeDetail.email || t('admin.notProvided')}</li>
                  <li><strong>Cargo:</strong> {employeeDetail.cargo || t('admin.notProvided')}</li>
                  <li><strong>Área laboral:</strong> {employeeDetail.areaLaboral || t('admin.notProvided')}</li>
                  <li><strong>{t('admin.memberSince')}:</strong> {formatDate(employeeDetail.fechaRegistro, lang)}</li>
                </ul>
              </div>
              <div className="admin-section">
                <h4>Datos de la empresa / facturación (sincronizados)</h4>
                <ul className="admin-list">
                  {BILLING_FIELDS.map(([key, label]) => (
                    <li key={key}><strong>{label}:</strong> {employeeDetail[key] || t('admin.notProvided')}</li>
                  ))}
                  {employeeDetail.sincronizadoFecha && (
                    <li><strong>Última sincronización:</strong> {formatDate(employeeDetail.sincronizadoFecha, lang)}</li>
                  )}
                </ul>
              </div>
              <div className="admin-section">
                <h4><FaFileInvoice /> Facturas del empleado</h4>
                {employeeFacturas(employeeDetail).length === 0 ? (
                  <p className="list-sub">No hay facturas registradas para este empleado.</p>
                ) : (
                  <ul className="admin-list">
                    {employeeFacturas(employeeDetail).map((r) => (
                      <li key={r.facturaId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <div>
                            <strong>{r.factura?.numero || r.facturaId}</strong><br />
                            <small>{formatDate(r.factura?.fecha, lang)} · {CURRENCY}{Number(r.factura?.monto || 0).toFixed(2)}</small>
                          </div>
                          <div className="member-actions">
                            <InvoiceBadge estado={r.factura?.estado} />
                            {r.factura?.estado !== 'completada' && (
                              <button className="btn btn-outline btn-sm" onClick={() => validateFactura(r)} disabled={busy === r.uid}>
                                <FaCheck /> Validar
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {editing && (
        <AdminEditPersonModal
          uid={editing.uid}
          person={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}