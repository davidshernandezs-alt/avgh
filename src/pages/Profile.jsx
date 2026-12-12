import { useRef, useState, useEffect } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { ref, update } from 'firebase/database'
import { db, DB_ROOT } from '../firebase'
import {
  FaUserPen,
  FaCheck,
  FaXmark,
  FaArrowLeft,
  FaFileInvoice,
  FaGraduationCap,
  FaClockRotateLeft,
  FaFileArrowUp,
  FaFilePdf,
  FaImage,
  FaAward,
  FaCircleCheck,
  FaLock,
  FaPowerOff,
  FaTriangleExclamation
} from 'react-icons/fa6'
import { useLang } from '../i18n'
import { useAuth } from '../auth/AuthContext'
import { useMyInscriptions, useMyFacturas, useActivities, useUserCertificates, uploadComprobante, createInscription } from '../data/useData'
import SurveyModal from '../components/SurveyModal'
import UserQuestions from '../components/UserQuestions'
import { formatDate } from '../components/ActivityCard'
import AttachmentButtons from '../components/AttachmentButtons'
import { getMissingProfileFields, getProfileCompletion } from '../utils/profileCompletion'
import ProfileCompletionRing from '../components/ProfileCompletionRing'
import { CURRENCY } from '../config'
import { fileToStorable } from '../utils/files'
import { getReceipt, isPdfUrl, viewReceipt, downloadReceipt } from '../utils/receiptFile'
import TicketModal from '../components/TicketModal'
import CertificateModal from '../components/CertificateModal'
import CompanyEmployees from '../components/CompanyEmployees'

const paymentLabels = {
  transfer: 'insc.payment.transfer',
  mobile: 'insc.payment.mobile',
  cash: 'insc.payment.cash',
  card: 'insc.payment.card'
}

// Formateo de entrada: cédula (12345678 -> 1234.5678), RIF (J12345678 -> J-12345678), teléfono (0412 123 4567)
const maskDni = (v = '') => {
  const d = String(v).replace(/\D/g, '').slice(0, 8)
  return d.length > 4 ? `${d.slice(0, 4)}.${d.slice(4)}` : d
}

const maskRif = (v = '') => {
  const r = String(v).toUpperCase().replace(/[^A-Z0-9-]/g, '')
  if (r && /^[A-Z]$/.test(r)) return r + '-'
  const m = r.match(/^([A-Z])-?(\d{1,8})-?(\d?)$/)
  if (!m) return r
  const letter = m[1]
  const digits = m[2] || ''
  const check = m[3] || ''
  return check ? `${letter}-${digits}-${check}` : (digits ? `${letter}-${digits}` : letter)
}

const maskPhone = (v = '') => {
  const d = String(v).replace(/\D/g, '').slice(0, 11)
  if (!d) return ''
  if (d.startsWith('0') && d.length > 1) {
    const area = d.slice(1, 4)
    const mid = d.slice(4, 7)
    const num = d.slice(7, 11)
    let out = `0${area}`
    if (mid) out += ` ${mid}`
    if (num) out += ` ${num}`
    return out
  }
  return d.replace(/(\d{3})(?=\d)/g, '$1 ').trim()
}

const maskEmail = (v = '') => String(v).trim().toLowerCase()

function ReceiptUpload({ factura, uid }) {
  const { t } = useLang()
  const inputRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const has = !!factura?.comprobante

  const handle = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setBusy(true)
    setMsg('')
    try {
      const stored = await fileToStorable(file, 1200, 'fit')
      await uploadComprobante({
        uid,
        facturaId: factura.id,
        dataUrl: stored.dataUrl,
        nombre: stored.name,
        tipo: stored.type
      })
      setMsg(t('profile.receiptSaved'))
    } catch (err) {
      setMsg(
        err.message === 'too-large' ? t('profile.receiptTooLarge') : t('profile.receiptBadType')
      )
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const isPdf = factura?.comprobante?.startsWith('data:application/pdf')

  return (
    <div className={`receipt-box ${has ? 'is-filled' : ''}`}>
      <div className="receipt-head">
        {has ? (
          <>
            {isPdf ? <FaFilePdf className="receipt-icon" /> : <FaImage className="receipt-icon" />}
            <span className="receipt-label">
              {t('profile.receiptUploaded')}: {factura.comprobanteNombre || t('profile.receipt')}
            </span>
          </>
        ) : (
          <span className="receipt-label">{t('profile.receipt')}</span>
        )}
      </div>

      {has && (
        <div className="btn-row btn-row-sm">
          {!isPdf && (
            <img src={getReceipt(factura.comprobante)?.url} alt={t('profile.receipt')} className="receipt-thumb" />
          )}
          <button className="btn btn-outline btn-sm" onClick={() => viewReceipt(factura.comprobante)}>
            <FaFilePdf /> {isPdf ? t('profile.openPdf') : 'Ver imagen'}
          </button>
          <button className="btn btn-outline btn-sm" onClick={() => downloadReceipt(factura.comprobante, factura.comprobanteNombre)}>
            ↓ Descargar
          </button>
        </div>
      )}
      {!has && <p className="receipt-empty">{t('profile.receiptEmpty')}</p>}

      <input ref={inputRef} type="file" accept="image/jpeg,image/png,application/pdf" className="hidden-input" id={`rec-${factura.id}`} onChange={handle} />
      <label htmlFor={`rec-${factura.id}`} className="btn btn-ghost btn-sm">
        <FaFileArrowUp /> {busy ? t('profile.uploading') : has ? t('profile.replaceReceipt') : t('profile.uploadReceipt')}
      </label>
      <p className="receipt-hint">{t('profile.receiptHint')}</p>
      {msg && <p className="form-success receipt-msg">{msg}</p>}
    </div>
  )
}

export default function Profile() {
  const { user, profile, loading, updateProfileData, logout } = useAuth()
  const { lang, t } = useLang()
  const { items: inscripciones, loading: loadingInsc } = useMyInscriptions(user?.uid)
  const { items: facturas, loading: loadingFact } = useMyFacturas(user?.uid)
  const { items: actividades, loading: loadingAct } = useActivities()
  const { items: certificates, loading: loadingCerts } = useUserCertificates(user?.uid)

  // Permitir que el admin vea su propio perfil sin redirigir al panel
  // if (profile?.rol === 'admin') return <Navigate to="/admin/panel" replace />

  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [showQr, setShowQr] = useState(null)
  const [showCert, setShowCert] = useState(null)
  const [surveyBusy, setSurveyBusy] = useState(null)
  const [showSurvey, setShowSurvey] = useState(null)
  const [notifOculta, setNotifOculta] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [asambleaBusy, setAsambleaBusy] = useState('')

  useEffect(() => {
    const onEdit = () => startEdit()
    const onOpen = () => setDrawerOpen(true)
    window.addEventListener('avgh:profile-edit', onEdit)
    window.addEventListener('avgh:open-user-menu', onOpen)
    return () => {
      window.removeEventListener('avgh:profile-edit', onEdit)
      window.removeEventListener('avgh:open-user-menu', onOpen)
    }
  }, [profile])

  // Inscripción recién aprobada por el admin: aviso pendiente en el perfil.
  const notifAprobacion = inscripciones.find(
    (i) => i.aprobadaNotifFecha && i.aprobadaNotifVista !== true
  )
  const notifTitulo = notifAprobacion
    ? actividades.find((a) => a.id === notifAprobacion.actividadId)?.titulo
    : null
  const notifNombre = typeof notifTitulo === 'object'
    ? (notifTitulo?.es || notifTitulo?.en)
    : notifTitulo

  const marcarNotifVista = async () => {
    setNotifOculta(true)
    if (!notifAprobacion || !user?.uid) return
    try {
      await update(ref(db, `${DB_ROOT}/inscripciones/${user.uid}/${notifAprobacion.actividadId}`), {
        aprobadaNotifVista: true
      })
    } catch {
      /* si falla, el aviso se oculta igual en esta sesión */
    }
  }

  const surveyDone = (actividadId) =>
    !!inscripciones.find((i) => i.actividadId === actividadId)?.encuestaCompletada

  const handleSurveyDone = (actividadId) => setShowSurvey(actividadId)

  // Certificados: solo se muestran si el admin los emitió Y el usuario ya
  // respondió la encuesta de satisfacción de esa actividad.
  const certificadosVisibles = certificates.filter((c) => surveyDone(c.actividadId))

  const removePhoto = async () => {
    setBusy(true)
    try {
      await updateProfileData({ foto: '' })
      setForm((f) => ({ ...f, foto: '' }))
      setSaved(true)
    } finally {
      setBusy(false)
    }
  }

  // Permitir que el admin vea su propio perfil sin redirigir al panel
  // if (profile?.rol === 'admin') return <Navigate to="/admin/panel" replace />

  const startEdit = () => {
    setForm({
      nombres: profile?.nombres || '',
      apellidos: profile?.apellidos || '',
      telefono: profile?.telefono || '',
      dni: profile?.dni || '',
      email: profile?.email || user?.email || '',
      edad: profile?.edad || '',
      sexo: profile?.sexo || '',
      foto: profile?.foto || '',
      rif: profile?.rif || '',
      cedula: profile?.cedula || '',
      nombreEmpresa: profile?.nombreEmpresa || '',
      telefonoCelular: profile?.telefonoCelular || '',
      telefonoEmpresa: profile?.telefonoEmpresa || '',
      cargo: profile?.cargo || '',
      direccionFiscal: profile?.direccionFiscal || '',
      direccionOficina: profile?.direccionOficina || '',
      contactoFacturaNombre: profile?.contactoFacturaNombre || '',
      contactoFacturaEmail: profile?.contactoFacturaEmail || '',
      responsableNombre: profile?.responsableNombre || '',
      responsableTelefono: profile?.responsableTelefono || '',
      comoSeEntero: profile?.comoSeEntero || '',
      perfilAsistente: profile?.perfilAsistente || 'asistente'
    })
    setSaved(false)
    setEditing(true)
  }

  const onPhoto = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setReading(true)
    try {
      const stored = await fileToStorable(file, 500)
      setForm((f) => ({ ...f, foto: stored.dataUrl }))
    } catch {
      /* tipo no permitido: se ignora */
    } finally {
      setReading(false)
    }
  }

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    await updateProfileData(form)
    setBusy(false)
    setSaved(true)
    setEditing(false)
  }

  const actById = {}
  actividades.forEach((a) => {
    actById[a.id] = a
  })

  const actTitle = (id) => {
    const a = actById[id]
    if (!a) return ''
    return a.titulo && typeof a.titulo === 'object' ? (a.titulo[lang] || a.titulo.es) : a.titulo
  }

  if (loading) return <div className="page"><div className="loading">{t('cat.loading')}</div></div>

  const fullName = profile ? `${profile.nombres || ''} ${profile.apellidos || ''}`.trim() : ''
  // Un usuario se considera "de empresa" si es jurídico o si está afiliado
  // corporativamente (incluye a los empleados registrados por la empresa).
  const esAfiliadoCorporativo = profile?.afiliado === true && profile?.tipoAfiliacion === 'corporativo'
  const mostrarBloqueEmpresa = profile?.tipoPersona === 'juridico' || esAfiliadoCorporativo
  const empresaNombre = profile?.nombreEmpresa || profile?.empresa || ''
  const esAfiliadoActivo = profile?.afiliado === true && !profile?.bloqueado
  const missingProfileFields = getMissingProfileFields(profile)
  const profileCompletion = getProfileCompletion(profile)
  const asambleasActivas = actividades.filter((a) => {
    if (a.tipo !== 'asamblea') return false
    const ts = a.fechaInicio ? Number(a.fechaInicio) : null
    if (!ts) return true
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0)
    return ts >= hoy.getTime() - 86400000
  })
  const asambleasPendientes = asambleasActivas.filter(
    (a) => !inscripciones.some((i) => i.actividadId === a.id)
  )

  const confirmarAsamblea = async (act) => {
    if (!user?.uid || !act?.id) return
    if (!esAfiliadoActivo) {
      window.alert('Debes estar afiliado y activo para confirmar tu asistencia a la asamblea.')
      return
    }
    setAsambleaBusy(act.id)
    try {
      await createInscription({
        uid: user.uid,
        actividad: act,
        user: {
          nombres: profile?.nombres || '',
          apellidos: profile?.apellidos || '',
          dni: profile?.dni || profile?.cedula || '',
          email: profile?.email || user.email || '',
          telefono: profile?.telefono || profile?.telefonoCelular || '',
          empresa: profile?.nombreEmpresa || profile?.empresa || ''
        },
        metodoPago: 'gratis',
        estado: 'pendiente',
        monto: 0,
        tipoAsistente: 'regular',
        afiliado: true,
        planAfiliacion: profile?.tipoAfiliacion || profile?.planAfiliacion || 'individual'
      })
    } catch (err) {
      window.alert(err?.message || 'No se pudo confirmar tu asistencia. Intenta de nuevo.')
    } finally {
      setAsambleaBusy('')
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <Link to="/" className="btn-icon" aria-label="Volver">
          <FaArrowLeft />
        </Link>
        <div className="page-head-text">
          <h1>{t('profile.title')}</h1>
        </div>
      </div>

      <div className="btn-row" style={{ marginBottom: '16px' }}>
        <button className="btn btn-outline btn-sm text-danger" onClick={() => logout()}>
          <FaPowerOff /> {t('profile.logout')}
        </button>
      </div>

      {notifAprobacion && !notifOculta && (
        <div className="profile-approval-notif" role="status">
          <FaCircleCheck className="approval-icon" />
          <div className="approval-text">
            <strong>¡Tu inscripción fue aprobada!</strong>
            <span>
              {notifNombre ? `Inscripción a "${notifNombre}" aprobada. ` : ''}
              Visualiza tu QR en tu perfil.
            </span>
          </div>
          <div className="approval-actions">
            <button className="btn btn-primary btn-sm" onClick={() => {
              setShowQr(notifAprobacion.actividadId)
              marcarNotifVista()
            }}>
              Ver mi QR
            </button>
            <button className="btn btn-ghost btn-sm" onClick={marcarNotifVista} aria-label="Cerrar aviso">
              <FaXmark />
            </button>
          </div>
        </div>
      )}

      {esAfiliadoActivo && asambleasPendientes.length > 0 && (
        <section className="panel" style={{ marginBottom: '16px', borderLeft: '4px solid var(--navy)' }}>
          <div className="panel-head">
            <FaCircleCheck />
            <h3>Confirma tu asistencia a la Asamblea</h3>
          </div>
          <p className="auth-hint">
            Tienes asambleas disponibles. Confirma tu asistencia para que el administrador pueda aprobar tu participación y habilitar tu QR.
          </p>
          <ul className="list">
            {asambleasPendientes.map((a) => (
              <li key={a.id} className="list-item flex-wrap">
                <div className="list-main">
                  <strong>{actTitle(a.id)}</strong>
                  <span className="list-sub">
                    {a.fechaInicio ? formatDate(a.fechaInicio, lang) : 'Fecha por confirmar'}
                    {a.modalidad ? ` · ${a.modalidad}` : ''}
                  </span>
                </div>
                <div className="profile-insc-actions">
                  <Link to={`/actividad/asamblea/${a.id}`} className="btn btn-outline btn-sm">Ver</Link>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={asambleaBusy === a.id}
                    onClick={() => confirmarAsamblea(a)}
                  >
                    {asambleaBusy === a.id ? '...' : 'Confirmar asistencia'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {missingProfileFields.length > 0 && (
        <div style={{ marginBottom: '16px', padding: '14px 16px', border: '1px solid #f59e0b', borderLeft: '4px solid #f59e0b', borderRadius: '12px', background: '#fffbeb', display: 'flex', gap: '12px', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', flex: 1, minWidth: '240px' }}>
            <FaTriangleExclamation style={{ color: '#d97706', marginTop: '2px', flexShrink: 0 }} />
            <div>
              <strong style={{ display: 'block', color: '#92400e', marginBottom: '4px' }}>Tu perfil está incompleto</strong>
              <span style={{ color: '#92400e', fontSize: '14px', lineHeight: 1.4 }}>
                Actualiza tus datos para continuar sin inconvenientes.
                {' '}Te falta: {missingProfileFields.slice(0, 3).join(', ')}
                {missingProfileFields.length > 3 ? ` y ${missingProfileFields.length - 3} más.` : '.'}
              </span>
            </div>
          </div>
          {!editing && (
            <button className="btn btn-primary btn-sm" onClick={startEdit}>
              Actualizar datos
            </button>
          )}
        </div>
      )}

      {/* Datos personales */}
      <section className="profile-card">
        <div className="profile-banner" />
        <div className="profile-row">
          <ProfileCompletionRing profile={profile}>
            <div className="avatar">
              {profile?.foto ? (
                <img src={profile.foto} alt={fullName} className="avatar-img" />
              ) : (
                `${(profile?.nombres?.[0] || '')}${(profile?.apellidos?.[0] || '')}`.toUpperCase()
              )}
            </div>
          </ProfileCompletionRing>
          <div className="profile-info">
            <h2>{fullName || user?.email}</h2>
            <p>{profile?.email || user?.email}</p>
            <span className={`profile-completion-text ring-${profileCompletion.status}`}>
              {profileCompletion.status === 'complete' ? 'Datos completos' : profileCompletion.status === 'critical' ? 'Faltan datos críticos' : 'Datos parciales'} · {profileCompletion.percent}%
            </span>
            {profile?.codigoAfiliado && <span className="badge-member">Código: {profile.codigoAfiliado}</span>}
            {profile?.afiliado && <span className="badge-member">{t('profile.member')}</span>}
          </div>
          {!editing && (
            <button className="btn-icon" onClick={startEdit} aria-label={t('profile.edit')} title={t('profile.edit')}>
              <FaUserPen />
            </button>
          )}
          {!editing && profile?.foto && (
            <button
              type="button"
              className="btn btn-outline btn-sm text-danger"
              onClick={removePhoto}
              disabled={busy}
            >
              🗑️ Quitar foto
            </button>
          )}
        </div>

        {!editing && (profile?.edad || profile?.sexo) && (
          <p className="profile-since">
            {[profile?.['edad'] && `${t('profile.age')}: ${profile.edad}`, profile?.sexo && `${t('profile.sex')}: ${t(`profile.sex.${profile.sexo}`)}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}

        {profile?.fechaRegistro && (
          <p className="profile-since">
            {t('profile.memberSince')}: {formatDate(profile.fechaRegistro, lang)}
          </p>
        )}

        {!editing && mostrarBloqueEmpresa && (
          <div className="company-block">
            <h4>{t('profile.companyData')}</h4>
            <ul className="admin-list">
              <li><strong>{t('home.rif')}:</strong> {profile.rif || t('admin.notProvided')}</li>
              <li><strong>{t('home.nombreEmpresa')}:</strong> {empresaNombre || t('admin.notProvided')}</li>
              <li><strong>{t('home.cargo')}:</strong> {profile.cargo || t('admin.notProvided')}</li>
              <li><strong>{t('home.telefonoEmpresa')}:</strong> {profile.telefonoEmpresa || t('admin.notProvided')}</li>
              <li><strong>{t('home.direccionFiscal')}:</strong> {profile.direccionFiscal || t('admin.notProvided')}</li>
              <li><strong>{t('home.direccionOficina')}:</strong> {profile.direccionOficina || t('admin.notProvided')}</li>
              <li><strong>{t('home.cedula')}:</strong> {profile.cedula || t('admin.notProvided')}</li>
              <li><strong>{t('home.contactoFacturaNombre')}:</strong> {profile.contactoFacturaNombre || t('admin.notProvided')}</li>
              <li><strong>{t('home.contactoFacturaEmail')}:</strong> {profile.contactoFacturaEmail || t('admin.notProvided')}</li>
              <li><strong>{t('home.responsableNombre')}:</strong> {profile.responsableNombre || t('admin.notProvided')}</li>
              <li><strong>{t('home.responsableTelefono')}:</strong> {profile.responsableTelefono || t('admin.notProvided')}</li>
              <li><strong>{t('home.comoSeEntero')}:</strong> {profile.comoSeEntero ? t(`home.comoSeEntero.${profile.comoSeEntero}`) : t('admin.notProvided')}</li>
            </ul>
          </div>
        )}

        {!editing && profile?.tipoPersona === 'juridico' && (
          <CompanyEmployees companyUid={user?.uid} companyName={empresaNombre} />
        )}

        {editing ? (
          <form className="form form-pad" onSubmit={save}>
            <div className="field-row">
              <label className="field-label">
                <span>{t('home.firstName')}</span>
                <input className="input" value={form.nombres} onChange={(e) => setForm({ ...form, nombres: e.target.value })} required />
              </label>
              <label className="field-label">
                <span>{t('home.lastName')}</span>
                <input className="input" value={form.apellidos} onChange={(e) => setForm({ ...form, apellidos: e.target.value })} required />
              </label>
            </div>
            <label className="field-label">
              <span>{t('home.phone')}</span>
              <input className="input" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: maskPhone(e.target.value) })} required />
            </label>
            <div className="field-row">
              <label className="field-label">
                <span>{t('profile.dni')} <em>({t('profile.dniHint')})</em></span>
                <input className="input" value={form.dni} onChange={(e) => setForm({ ...form, dni: maskDni(e.target.value) })} />
              </label>
              <label className="field-label">
                <span>{t('home.email')}</span>
                <input type="email" className="input" value={form.email} onChange={(e) => setForm({ ...form, email: maskEmail(e.target.value) })} required />
              </label>
            </div>
            <div className="field-row">
              <label className="field-label">
                <span>{t('profile.age')}</span>
                <input type="number" min="0" max="120" className="input" value={form.edad ?? ''} onChange={(e) => setForm({ ...form, edad: e.target.value })} />
              </label>
              <div className="field-label">
                <span>{t('profile.sex')}</span>
                <select className="input" value={form.sexo ?? ''} onChange={(e) => setForm({ ...form, sexo: e.target.value })}>
                  <option value="">—</option>
                  <option value="f">{t('profile.sex.f')}</option>
                  <option value="m">{t('profile.sex.m')}</option>
                  <option value="o">{t('profile.sex.o')}</option>
                </select>
              </div>
            </div>
            <div className="field-label">
              <span>{t('profile.photo')} <em>({t('profile.photoHint')})</em></span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <label className="photo-upload" style={{ cursor: 'pointer' }}>
                  {form.foto ? (
                    <img src={form.foto} alt={t('profile.photo')} className="photo-upload-img" />
                  ) : (
                    <span className="photo-upload-empty">{t('profile.noPhoto')}</span>
                  )}
                  <input type="file" accept="image/jpeg,image/png" className="hidden-input" onChange={onPhoto} />
                </label>
                {form.foto && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm text-danger"
                    onClick={() => setForm({ ...form, foto: '' })}
                  >
                    🗑️ Quitar foto
                  </button>
                )}
              </div>
              {reading && <p className="receipt-hint">{t('profile.readingFile')}</p>}
            </div>

            <div className="field-label">
              <span>Tipo de participante / rol en la organización</span>
              <select
                className="input"
                value={form.perfilAsistente || 'asistente'}
                onChange={(e) => setForm({ ...form, perfilAsistente: e.target.value })}
              >
                <option value="asistente">Asistente</option>
                <option value="junta">Junta Directiva</option>
                <option value="facilitador">Facilitador</option>
              </select>
              <em>Esto permite al sistema identificarlo más fácilmente al inscribirlo en eventos, cursos o talleres.</em>
            </div>

            {profile?.tipoPersona === 'juridico' && (
              <div className="company-edit">
                <h4>{t('profile.editCompany')}</h4>
                <div className="field-row">
                  <label className="field-label">
                    <span>{t('home.rif')}</span>
                    <input className="input" value={form.rif ?? ''} onChange={(e) => setForm({ ...form, rif: maskRif(e.target.value) })} />
                  </label>
                  <label className="field-label">
                    <span>{t('home.cedula')}</span>
                    <input className="input" value={form.cedula ?? ''} onChange={(e) => setForm({ ...form, cedula: maskDni(e.target.value) })} />
                  </label>
                </div>
                <label className="field-label">
                  <span>{t('home.nombreEmpresa')}</span>
                  <input className="input" value={form.nombreEmpresa ?? ''} onChange={(e) => setForm({ ...form, nombreEmpresa: e.target.value })} />
                </label>
                <div className="field-row">
                  <label className="field-label">
                    <span>{t('home.telefonoCelular')}</span>
                    <input className="input" value={form.telefonoCelular ?? ''} onChange={(e) => setForm({ ...form, telefonoCelular: maskPhone(e.target.value) })} />
                  </label>
                  <label className="field-label">
                    <span>{t('home.telefonoEmpresa')}</span>
                    <input className="input" value={form.telefonoEmpresa ?? ''} onChange={(e) => setForm({ ...form, telefonoEmpresa: maskPhone(e.target.value) })} />
                  </label>
                </div>
                <label className="field-label">
                  <span>{t('home.cargo')}</span>
                  <input className="input" value={form.cargo ?? ''} onChange={(e) => setForm({ ...form, cargo: e.target.value })} />
                </label>
                <label className="field-label">
                  <span>{t('home.direccionFiscal')}</span>
                  <input className="input" value={form.direccionFiscal ?? ''} onChange={(e) => setForm({ ...form, direccionFiscal: e.target.value })} />
                </label>
                <label className="field-label">
                  <span>{t('home.direccionOficina')}</span>
                  <input className="input" value={form.direccionOficina ?? ''} onChange={(e) => setForm({ ...form, direccionOficina: e.target.value })} />
                </label>
                <div className="field-row">
                  <label className="field-label">
                    <span>{t('home.contactoFacturaNombre')}</span>
                    <input className="input" value={form.contactoFacturaNombre ?? ''} onChange={(e) => setForm({ ...form, contactoFacturaNombre: e.target.value })} />
                  </label>
                  <label className="field-label">
                    <span>{t('home.contactoFacturaEmail')}</span>
                    <input className="input" value={form.contactoFacturaEmail ?? ''} onChange={(e) => setForm({ ...form, contactoFacturaEmail: maskEmail(e.target.value) })} />
                  </label>
                </div>
                <div className="field-row">
                  <label className="field-label">
                    <span>{t('home.responsableNombre')}</span>
                    <input className="input" value={form.responsableNombre ?? ''} onChange={(e) => setForm({ ...form, responsableNombre: e.target.value })} />
                  </label>
                  <label className="field-label">
                    <span>{t('home.responsableTelefono')}</span>
                    <input className="input" value={form.responsableTelefono ?? ''} onChange={(e) => setForm({ ...form, responsableTelefono: maskPhone(e.target.value) })} />
                  </label>
                </div>
                <div className="field-label">
                  <span>{t('home.comoSeEntero')}</span>
                  <select className="input" value={form.comoSeEntero ?? ''} onChange={(e) => setForm({ ...form, comoSeEntero: e.target.value })}>
                    <option value="">—</option>
                    {['promocion', 'correo', 'redes', 'internet', 'referidos', 'otro'].map((o) => (
                      <option key={o} value={o}>{t(`home.comoSeEntero.${o}`)}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? '...' : <><FaCheck /> {t('profile.save')}</>}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
                <FaXmark /> {t('profile.cancel')}
              </button>
            </div>
          </form>
        ) : (
          saved && <p className="form-success">{t('profile.saved')}</p>
        )}
      </section>

      {/* Acceso a la página de afiliación */}
      <section className="aff-profile-cta">
        <div>
          <h3>{profile?.afiliado ? 'Afiliación AVGH' : 'Aún no eres afiliado'}</h3>
          <p>
            {profile?.afiliado
              ? 'Consulta los beneficios y mantén actualizados tus datos de afiliación.'
              : 'Conoce los planes individual y corporativo, los requisitos y los datos de pago.'}
          </p>
        </div>
        <Link to="/afiliacion" className="btn btn-primary btn-sm">
          {profile?.afiliado ? 'Ver afiliación' : 'Afiliarme'}
        </Link>
      </section>

      {/* Cursos inscritos */}
      <section className="panel">
        <div className="panel-head">
          <FaGraduationCap />
          <h3>{t('profile.myCourses')}</h3>
        </div>
        {loadingInsc || loadingAct ? (
          <div className="loading">{t('cat.loading')}</div>
        ) : inscripciones.length === 0 ? (
          <div className="panel-empty">
            <p>{t('profile.noCourses')}</p>
            <Link to="/catalog/course" className="btn btn-primary btn-sm">{t('profile.browseCourses')}</Link>
          </div>
        ) : (
          <ul className="list">
            {inscripciones.map((ins) => {
              const isConfirmed = ins.estado === 'confirmada'
              const inscFactura = facturas.find((f) => f.actividadId === ins.actividadId)
              const isPaid = ['completada', 'aprobada'].includes(inscFactura?.estado) || (Number(ins.monto) === 0 && isConfirmed)
              const canShowQr = isConfirmed && isPaid
              const act = actividades.find((a) => a.id === ins.actividadId)
              const modalidadRaw = String(
                act?.modalidad && typeof act.modalidad === 'object'
                  ? (act.modalidad.es || act.modalidad.en || '')
                  : (act?.modalidad || '')
              ).toLowerCase()
              const isOnline = ['online', 'virtual', 'en línea', 'en linea'].some((x) => modalidadRaw.includes(x))
              const attended = ins.presente === true || !!ins.fechaAsistencia
              const canSeeMaterial = isOnline ? isConfirmed : (isConfirmed && attended)
              const materiales = Array.isArray(act?.material) ? act.material : []
              return (
                <li key={ins.actividadId} className="list-item flex-wrap">
                  <div className="list-main">
                    <strong>{actTitle(ins.actividadId)}</strong>
                    <span className="list-sub">
                      {t('profile.enrolledOn')}: {formatDate(ins.fecha, lang)}
                      {ins.monto > 0 ? ` · ${CURRENCY}${ins.monto}` : ''}
                    </span>
                    {ins.nota && <span className="list-sub admin-note">Nota: {ins.nota}</span>}
                    {ins.codigoAsistenciaOnline && (
                      <span className="list-sub">Código asistencia online: <strong>{ins.codigoAsistenciaOnline}</strong></span>
                    )}
                    {isConfirmed && !isPaid && (
                      <span className="list-sub" style={{ color: 'var(--warn)', fontWeight: 600, marginTop: '4px', display: 'block' }}>
                        ⚠️ {t('profile.invoiceReminder')}
                      </span>
                    )}
                    {canSeeMaterial && (
                      <div style={{ marginTop: '10px', padding: '10px 12px', border: '1px solid rgba(0,26,84,.12)', borderRadius: '10px', background: '#f8fafc', width: '100%' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: materiales.length > 0 ? '8px' : 0 }}>
                          <strong style={{ fontSize: '13px', color: 'var(--navy, #001a54)' }}>Material de apoyo</strong>
                          <span style={{ fontSize: '12px', fontWeight: 700, color: materiales.length > 0 ? 'var(--green, #1a7f37)' : 'var(--muted, #667085)' }}>
                            {materiales.length > 0 ? 'Disponible' : 'No disponible'}
                          </span>
                        </div>
                        {materiales.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {materiales.map((m, i) => (
                              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '8px 10px', background: '#fff', border: '1px solid rgba(0,26,84,.08)', borderRadius: '8px' }}>
                                <span style={{ fontSize: '13px', color: '#334155', lineHeight: 1.4, flex: 1, wordBreak: 'break-word' }}>{m.nombre || 'Material'}</span>
                                <div style={{ flexShrink: 0 }}>
                                  <AttachmentButtons value={m} label="Ver" fallbackName={m.nombre || 'material'} />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="profile-insc-actions">
                    <span className={`badge badge-${ins.estado}`}>{t(`insc.status${cap(ins.estado)}`)}</span>
                    {canShowQr && (
                      <button className="btn btn-outline btn-sm" onClick={() => setShowQr(ins.actividadId)}>
                        QR
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Encuesta de satisfacción */}
      {(() => {
        const pendientes = inscripciones.filter(
          (i) => i.presente === true && !i.encuestaCompletada
        )
        if (pendientes.length === 0) return null
        return (
          <section className="panel">
            <div className="panel-head">
              <FaAward />
              <h3>Encuesta de satisfacción</h3>
            </div>
            <p className="auth-hint">
              Comparte tu experiencia. Al responder la encuesta podrás ver y descargar el certificado de la actividad.
            </p>
            <ul className="list">
              {pendientes.map((ins) => (
                <li key={ins.actividadId} className="list-item flex-wrap">
                  <div className="list-main">
                    <strong>{actTitle(ins.actividadId) || ins.actividadId}</strong>
                    <span className="list-sub">Participaste el {formatDate(ins.fechaAsistencia || ins.fecha, lang)}</span>
                  </div>
                  <div className="profile-insc-actions">
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => handleSurveyDone(ins.actividadId)}
                    >
                      Responder encuesta
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })()}

      {/* Preguntas en vivo */}
      <UserQuestions actividades={actividades} inscripciones={inscripciones} />

      {/* Certificados emitidos */}
      <section className="panel">
        <div className="panel-head">
          <FaAward />
          <h3>{t('profile.certificates')}</h3>
        </div>
        {loadingCerts ? (
          <div className="loading">{t('cat.loading')}</div>
        ) : certificadosVisibles.length === 0 ? (
          <div className="panel-empty">
            <p>{certificates.length === 0
              ? t('profile.certificatesEmpty')
              : 'Responde la encuesta de satisfacción de la actividad para poder ver y descargar tu certificado.'}</p>
            <Link to="/catalog/event" className="btn btn-primary btn-sm">{t('profile.browseCourses')}</Link>
          </div>
        ) : (
          <ul className="list">
            {certificadosVisibles.map((cert) => (
              <li key={cert.actividadId} className="list-item invoice-item">
                <div className="list-main">
                  <strong className="invoice-num">
                    <FaAward /> {actTitle(cert.actividadId) || cert.titulo}
                  </strong>
                  <span className="list-sub">
                    {t('profile.certificates')}: {cert.titulo || ''}
                  </span>
                  <span className="list-sub">
                    {cert.fecha || ''}
                    {cert.duracion ? ` · ${cert.duracion}` : ''}
                    {cert.modalidad ? ` · ${cert.modalidad}` : ''}
                  </span>
                </div>
                <div className="invoice-right">
                  <span className={`badge badge-${cert.estado || 'emitido'}`}>{cert.estado || 'emitido'}</span>
                  <button className="btn btn-outline btn-sm" onClick={() => setShowCert(cert.actividadId)}>
                    <FaAward /> Ver / Descargar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Facturas y pagos */}
      <section className="panel">
        <div className="panel-head">
          <FaFileInvoice />
          <h3>{t('profile.invoices')}</h3>
        </div>
        {loadingFact ? (
          <div className="loading">{t('cat.loading')}</div>
        ) : facturas.length === 0 ? (
          <div className="panel-empty">
            <p>{t('profile.noInvoices')}</p>
            <Link to="/catalog/event" className="btn btn-primary btn-sm">{t('profile.browseCourses')}</Link>
          </div>
        ) : (
          <ul className="list">
            {facturas
              .slice()
              .sort((a, b) => (b.fecha || 0) - (a.fecha || 0))
              .map((f) => {
                const concepto = f.concepto && typeof f.concepto === 'object' ? (f.concepto[lang] || f.concepto.es) : f.concepto
                return (
                  <li key={f.id} className="list-item invoice-item">
                    <div className="list-main">
                      <strong className="invoice-num">
                        <FaClockRotateLeft /> {f.numero}
                      </strong>
                      <span className="list-sub">{concepto}</span>
                      <span className="list-sub">
                        {formatDate(f.fecha, lang)} · {t(paymentLabels[f.metodo] || 'insc.payment.transfer')}
                      </span>
                    </div>
                    <div className="invoice-right">
                      <strong>{f.monto > 0 ? `${CURRENCY}${f.monto}` : t('detail.free')}</strong>
                      <span className={`badge badge-${f.estado}`}>{t(`insc.status${cap(f.estado)}`)}</span>
                    </div>
                    <ReceiptUpload factura={f} uid={user?.uid} />
                  </li>
                )
              })}
          </ul>
        )}
      </section>

      {/* Cambiar contraseña (se abre desde el menú de usuario) */}
      {showQr && (
        <TicketModal
          user={{ uid: user?.uid, email: user?.email, ...profile }}
          insc={inscripciones.find((i) => i.actividadId === showQr)}
          act={actividades.find((a) => a.id === showQr)}
          factura={facturas.find((f) => f.actividadId === showQr)}
          onClose={() => setShowQr(null)}
        />
      )}

      {showCert && (
        <CertificateModal
          user={{ uid: user?.uid, email: user?.email, ...profile }}
          insc={inscripciones.find((i) => i.actividadId === showCert)}
          act={actividades.find((a) => a.id === showCert)}
          mode="view"
          saved={certificates.find((c) => c.actividadId === showCert)}
          onClose={() => setShowCert(null)}
        />
      )}

      {showSurvey && (
        <SurveyModal
          user={user}
          profile={profile}
          insc={{ actividadId: showSurvey }}
          act={actividades.find((a) => a.id === showSurvey)}
          onClose={() => setShowSurvey(null)}
          onDone={() => {
            setShowSurvey(null)
            setSaved(true)
          }}
        />
      )}

      {drawerOpen && (
        <div className="admin-sidebar-overlay" onClick={() => setDrawerOpen(false)}>
          <aside className="admin-sidebar admin-sidebar-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="admin-sidebar-drawer-head">
              <strong>Menú</strong>
              <button className="btn-icon" onClick={() => setDrawerOpen(false)} aria-label="Cerrar menú">
                <FaXmark />
              </button>
            </div>
            <button className="admin-side-action" onClick={() => { setDrawerOpen(false); startEdit() }}>
              <FaUserPen /> Editar datos
            </button>
            <button className="admin-side-action" onClick={() => {
              setDrawerOpen(false)
              window.dispatchEvent(new Event('avgh:open-password-modal'))
            }}>
              <FaLock /> Cambiar contraseña
            </button>
            <button className="admin-side-logout" onClick={() => { setDrawerOpen(false); logout() }}>
              <FaPowerOff /> Cerrar sesión
            </button>
          </aside>
        </div>
      )}
    </div>
  )
}

function cap(s = '') {
  if (!s) return s
  return s.charAt(0).toUpperCase() + s.slice(1)
}