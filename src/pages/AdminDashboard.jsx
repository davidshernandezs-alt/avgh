import { useState, useMemo, useEffect, useRef } from 'react'
import {
  FaChartPie,
  FaUsers,
  FaGraduationCap,
  FaCircleCheck,
  FaBuilding,
  FaUser,
  FaChair,
  FaPlus,
  FaUserCheck,
  FaUserPlus,
  FaCheck,
  FaXmark,
  FaAward
} from 'react-icons/fa6'
import { ref, update, set, push, get } from 'firebase/database'
import { db, DB_ROOT } from '../firebase'
import { useLang } from '../i18n'
import { useActivities, useAllUsers, useAllInscripciones, useAllFacturas, createInscriptionWithCapacity, useSurveyResponses, saveUserCertificate } from '../data/useData'
import { registerManualUser } from '../data/affiliateImport'
import { createAccessAccount, repairUserAccess } from '../utils/accessTest'
import { SURVEY_QUESTIONS } from '../data/survey'
import { localize } from '../utils/localized'
import { formatDate } from '../components/ActivityCard'
import { playBeep } from '../utils/beep'
import { documentMatches } from '../utils/idDocument'
import { CURRENCY } from '../config'
import CertificateModal, { LinesEditor } from '../components/CertificateModal'
import AdminAnalytics from '../components/AdminAnalytics'

export default function AdminDashboard() {
  const { t, lang } = useLang()
  const { items: actividades } = useActivities()
  const { items: users } = useAllUsers()
  const { rows: inscripciones } = useAllInscripciones()
  const { rows: facturas } = useAllFacturas()
  const { rows: surveyRows, loading: loadingSurvey } = useSurveyResponses()

  // Métricas de la encuesta
  const surveyActividad = useMemo(() => {
    const ids = [...new Set(surveyRows.map((r) => r.actividadId))]
    if (ids.length <= 1) return ids[0] || ''
    return ''
  }, [surveyRows])
  const filteredSurvey = useMemo(
    () => surveyActividad ? surveyRows.filter((r) => r.actividadId === surveyActividad) : surveyRows,
    [surveyRows, surveyActividad]
  )
  const surveyTotals = useMemo(() => {
    const out = {}
    SURVEY_QUESTIONS.forEach((q) => {
      const vals = filteredSurvey.map((r) => r.respuestas?.[q.id]).filter((v) => typeof v === 'number')
      out[q.id] = {
        count: vals.length,
        avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0
      }
    })
    return out
  }, [filteredSurvey])

  const [selectedActId, setSelectedActId] = useState('') // Sin evento preseleccionado: el admin elige cuál ver
  const [periodMonths, setPeriodMonths] = useState(6)
  const [openPanel, setOpenPanel] = useState('') // 'inscripcion' | 'afiliacion' | 'registro' | 'certificados'
  const [asistenciaSort, setAsistenciaSort] = useState('nombre-asc')
  const [asistenciaTipo, setAsistenciaTipo] = useState('all')
  const [asistenciaSearch, setAsistenciaSearch] = useState('')
  const [asistenciaDia, setAsistenciaDia] = useState('')
  const togglePanel = (name) => setOpenPanel((p) => (p === name ? '' : name))
  const [manualForm, setManualForm] = useState({
    nombres: '',
    apellidos: '',
    dni: '',
    email: '',
    tipoAsistente: 'regular',
    metodoPago: 'cash',
    pagado: true,
    actividadId: actividades[0]?.id || ''
  })
  const [affiliateForm, setAffiliateForm] = useState({
    nombres: '',
    apellidos: '',
    dni: '',
    email: '',
    telefono: '',
    tipoPersona: 'natural',
    tipoAfiliacion: 'individual',
    nombreEmpresa: '',
    rif: '',
    telefonoEmpresa: '',
    direccionFiscal: '',
    direccionOficina: '',
    contactoFacturaNombre: '',
    contactoFacturaEmail: '',
    responsableNombre: '',
    responsableTelefono: ''
  })
  const [msg, setMsg] = useState('')
  const [affMsg, setAffMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [affBusy, setAffBusy] = useState(false)
  const [manualUserForm, setManualUserForm] = useState({
    nombres: '',
    apellidos: '',
    dni: '',
    email: '',
    telefono: '',
    tipoPersona: 'natural',
    afiliado: false,
    tipoAfiliacion: 'individual',
    nombreEmpresa: '',
    rif: '',
    telefonoEmpresa: '',
    direccionFiscal: '',
    direccionOficina: '',
    contactoFacturaNombre: '',
    contactoFacturaEmail: '',
    responsableNombre: '',
    responsableTelefono: '',
    cargo: ''
  })
  const [manualUserMsg, setManualUserMsg] = useState('')
  const [manualUserBusy, setManualUserBusy] = useState(false)
  const [certActId, setCertActId] = useState(actividades[0]?.id || '')
  const [certRow, setCertRow] = useState(null)
  const [certSort, setCertSort] = useState('nombre-asc')
  const [certTemplate, setCertTemplate] = useState({
    titulo: '', contenido: '', objetivo: '', facilitador: '', duracion: '', modalidad: '', fecha: ''
  })
  const [templateMsg, setTemplateMsg] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkMsg, setBulkMsg] = useState('')

  useEffect(() => {
    let active = true
    get(ref(db, `${DB_ROOT}/config/certificadoPlantilla`))
      .then((snap) => { if (active && snap.val()) setCertTemplate((p) => ({ ...p, ...snap.val() })) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const effectiveActId = selectedActId
  const certActIdEff = certActId || effectiveActId || actividades[0]?.id || ''
  const certAttendees = useMemo(
    () => inscripciones.filter((i) => i.actividadId === certActIdEff),
    [inscripciones, certActIdEff]
  )
  const certSorted = useMemo(() => {
    const nameOf = (r) => `${r.user?.nombres || ''} ${r.user?.apellidos || ''}`.trim() || r.user?.email || ''
    return [...certAttendees].sort((a, b) =>
      certSort === 'nombre-desc'
        ? nameOf(b).localeCompare(nameOf(a), 'es')
        : nameOf(a).localeCompare(nameOf(b), 'es')
    )
  }, [certAttendees, certSort])

  const loadTemplateFromActivity = () => {
    const act = actividades.find((a) => a.id === certActIdEff)
    if (!act) return
    const fecha = act.fecha ? new Date(act.fecha).toISOString().slice(0, 10) : ''
    setCertTemplate({
      titulo: localize(act.titulo, lang) || '',
      contenido: typeof act.contenido === 'string' ? act.contenido : String(act?.contenido?.es || act?.contenido?.en || ''),
      objetivo: typeof act.objetivoGeneral === 'object'
        ? (act.objetivoGeneral?.es || act.objetivoGeneral?.en || '')
        : (act?.objetivoGeneral || ''),
      facilitador: Array.isArray(act.facilitadores) ? act.facilitadores.join('\n') : String(act?.facilitadores || act?.instructor || ''),
      duracion: act.duracion || '',
      modalidad: typeof act.modalidad === 'object' ? (act.modalidad.es || act.modalidad.en || '') : (act.modalidad || ''),
      fecha
    })
    setTemplateMsg('Datos del evento cargados. Puedes editarlos antes de guardar.')
  }

  const saveTemplate = async () => {
    try {
      await set(ref(db, `${DB_ROOT}/config/certificadoPlantilla`), certTemplate)
      setTemplateMsg('✅ Plantilla guardada. Se aplicará a todos los certificados.')
    } catch {
      setTemplateMsg('❌ No se pudo guardar la plantilla.')
    }
  }

  const setTemplateField = (key, value) => {
    setCertTemplate((p) => ({ ...p, [key]: value }))
    setTemplateMsg('')
  }

  const prevCertActRef = useRef(certActIdEff)
  useEffect(() => {
    if (prevCertActRef.current === certActIdEff) return
    prevCertActRef.current = certActIdEff
    loadTemplateFromActivity()
  }, [certActIdEff])

  const applyTemplateToIssued = async () => {
    if (!certActIdEff) return
    if (!window.confirm('¿Aplicar la plantilla actual a todos los certificados ya emitidos de este evento?')) return
    setBulkBusy(true)
    setBulkMsg('')
    try {
      const snap = await get(ref(db, `${DB_ROOT}/certificados`))
      const all = snap.val() || {}
      const updates = {}
      Object.entries(all).forEach(([uid, acts]) => {
        Object.entries(acts || {}).forEach(([actId, data]) => {
          if (actId !== certActIdEff) return
          updates[`${DB_ROOT}/certificados/${uid}/${actId}`] = {
            ...(data || {}),
            ...certTemplate,
            nombre: data?.nombre || '',
            cedula: data?.cedula || '',
            uid,
            actividadId: actId,
            estado: 'emitido'
          }
        })
      })
      const n = Object.keys(updates).length
      if (n) await update(ref(db, '/'), updates)
      setBulkMsg(n ? `✅ Plantilla aplicada a ${n} certificado(s) emitidos.` : 'No hay certificados emitidos para este evento.')
    } catch (err) {
      console.error(err)
      setBulkMsg('❌ No se pudo aplicar la plantilla.')
    } finally {
      setBulkBusy(false)
    }
  }

  const emitAllCertificates = async () => {
    const elegibles = certSorted.filter((r) => r.presente === true && certCanIssue(r.tipoAsistente))
    if (!elegibles.length) {
      setBulkMsg('No hay asistentes presentes y elegibles para emitir certificados.')
      return
    }
    if (!window.confirm(`¿Emitir ${elegibles.length} certificado(s) con la plantilla actual?`)) return
    setBulkBusy(true)
    setBulkMsg('')
    try {
      for (const r of elegibles) {
        const u = r.user || {}
        const nombre = u.tipoPersona === 'juridico'
          ? (u.nombreEmpresa || '')
          : `${u.nombres || ''} ${u.apellidos || ''}`.trim()
        const cedula = u.tipoPersona === 'juridico'
          ? (u.rif || u.cedula || u.dni || '')
          : (u.cedula || u.dni || u.rif || '')
        await saveUserCertificate({
          uid: r.uid,
          actividadId: r.actividadId,
          data: {
            ...certTemplate,
            nombre,
            cedula,
            uid: r.uid,
            actividadId: r.actividadId,
            estado: 'emitido',
            creadoEn: Date.now()
          }
        })
      }
      setBulkMsg(`✅ ${elegibles.length} certificado(s) emitidos con la plantilla.`)
    } catch (err) {
      console.error(err)
      setBulkMsg('❌ No se pudieron emitir todos los certificados.')
    } finally {
      setBulkBusy(false)
    }
  }

  const certBadge = (tipo) => {
    if (tipo === 'afiliado') return <span className="badge" style={{ background: '#16a34a', color: '#fff' }}>🟢 Afiliado</span>
    if (tipo === 'noafiliado') return <span className="badge" style={{ background: '#6b7280', color: '#fff' }}>⚪ No Afiliado</span>
    if (tipo === 'invitado') return <span className="badge" style={{ background: '#3b82f6', color: '#fff' }}>🔵 Invitado especial</span>
    if (tipo === 'junta') return <span className="badge" style={{ background: '#7c3aed', color: '#fff' }}>🟣 Junta Directiva</span>
    if (tipo === 'facilitador') return <span className="badge" style={{ background: '#f59e0b', color: '#fff' }}>🟠 Facilitador</span>
    if (tipo === 'patrocinio') return <span className="badge" style={{ background: '#0d9488', color: '#fff' }}>🤝 Patrocinio</span>
    return <span className="badge badge-Confirmada">Regular</span>
  }

  const certCanIssue = (tipo) => (tipo || '') !== 'facilitador'

  // Métricas globales
  const totalUsers = users.filter((u) => u.rol !== 'admin').length
  const naturalCount = users.filter((u) => u.rol !== 'admin' && (u.tipoPersona || 'natural') === 'natural').length
  const juridicoCount = users.filter((u) => u.rol !== 'admin' && u.tipoPersona === 'juridico').length
  const totalInscritos = inscripciones.length
  const confirmadosCount = inscripciones.filter((i) => i.estado === 'confirmada' || i.estado === 'confirmed').length
  const activeCoursesCount = actividades.length

  // Aforo para el curso seleccionado
  const courseInscripciones = useMemo(() => {
    if (!effectiveActId) return []
    return inscripciones.filter((i) => i.actividadId === effectiveActId)
  }, [inscripciones, effectiveActId])

  // Listado de asistencia con búsqueda, filtro por tipo y orden configurable
  const attendanceList = useMemo(() => {
    const q = asistenciaSearch.trim().toLowerCase()
    let out = courseInscripciones.filter((i) => {
      const u = i.user || {}
      const matchTipo = asistenciaTipo === 'all' || (i.tipoAsistente || 'regular') === asistenciaTipo
      const matchSearch = !q || [u.nombres, u.apellidos, u.dni, u.cedula, u.email, u.empresa, u.nombreEmpresa]
        .some((v) => String(v || '').toLowerCase().includes(q))
      return matchTipo && matchSearch
    })
    const nameOf = (i) => `${i.user?.nombres || ''} ${i.user?.apellidos || ''}`.trim()
    const empresaOf = (i) => i.user?.nombreEmpresa || i.user?.empresa || ''
    const tipoOf = (i) => i.tipoAsistente || 'regular'
    out = [...out].sort((a, b) => {
      if (asistenciaSort === 'empresa') {
        const ea = empresaOf(a)
        const eb = empresaOf(b)
        if (!ea && eb) return 1
        if (ea && !eb) return -1
        const c = ea.localeCompare(eb, 'es')
        return c !== 0 ? c : nameOf(a).localeCompare(nameOf(b), 'es')
      }
      if (asistenciaSort === 'tipo') {
        const c = tipoOf(a).localeCompare(tipoOf(b), 'es')
        return c !== 0 ? c : nameOf(a).localeCompare(nameOf(b), 'es')
      }
      if (asistenciaSort === 'nombre-desc') return nameOf(b).localeCompare(nameOf(a), 'es')
      return nameOf(a).localeCompare(nameOf(b), 'es')
    })
    return out
  }, [courseInscripciones, asistenciaSort, asistenciaTipo, asistenciaSearch])

  const selectedAct = actividades.find((a) => a.id === effectiveActId)
  const diasEvento = useMemo(() => {
    if (Array.isArray(selectedAct?.fechas) && selectedAct.fechas.length > 0) return selectedAct.fechas
    if (selectedAct?.fechaInicio) return [new Date(selectedAct.fechaInicio).toISOString().slice(0, 10)]
    return []
  }, [selectedAct])
  const diaAsistencia = asistenciaDia || diasEvento[0] || ''
  const cupoNum = Number(selectedAct?.cupo)
  const maxSeats = cupoNum > 0 ? Math.max(cupoNum, courseInscripciones.length) : Math.max(100, courseInscripciones.length)

  // Generar cuadrícula de sillas basada en cupos e inscripciones
  const seats = useMemo(() => {
    const list = []
    for (let i = 1; i <= maxSeats; i++) {
      const ins = courseInscripciones[i - 1]
      let status = 'free' // gris por defecto
      const dayPresent = diaAsistencia ? ins?.asistenciaDias?.[diaAsistencia] === true : ins?.presente === true
      if (ins && dayPresent) {
        status = 'validated' // verde al marcar asistencia o escanear QR
      }
      list.push({ id: i, status, ins })
    }
    return list
  }, [maxSeats, courseInscripciones, diaAsistencia])

  const stats = useMemo(() => {
    let validated = 0
    let free = 0
    seats.forEach((s) => {
      if (s.status === 'validated') validated++
      else free++
    })
    return { validated, free }
  }, [seats])

  const handleManualEnroll = async (e) => {
    e.preventDefault()
    const targetActId = manualForm.actividadId || selectedActId || actividades[0]?.id
    if (!manualForm.nombres || !manualForm.dni || !targetActId) {
      setMsg(t('home.requiredField'))
      return
    }
    setBusy(true)
    setMsg('')
    try {
      const act = actividades.find((a) => a.id === targetActId)
      const esGratis = ['exonerado', 'invitado', 'junta', 'facilitador'].includes(manualForm.tipoAsistente)
      const pagado = esGratis || manualForm.pagado
      const cleanDni = String(manualForm.dni || '').replace(/\D/g, '')
      const existing = users.find((u) =>
        documentMatches(u?.dni, cleanDni) || documentMatches(u?.cedula, cleanDni) ||
        (manualForm.email && String(u?.email || '').trim().toLowerCase() === manualForm.email.trim().toLowerCase())
      )
      let uid
      let authEmail
      if (existing) {
        const reparado = await repairUserAccess(existing)
        if (!reparado.ok) throw new Error(reparado.error || 'No se pudo crear la cuenta de acceso.')
        uid = reparado.uid || existing.uid
        authEmail = reparado.email || existing.authEmail || existing.email
      } else {
        const cuenta = await createAccessAccount({
          email: manualForm.email || '',
          password: cleanDni,
          id: cleanDni
        })
        uid = cuenta.uid
        authEmail = cuenta.email
      }
      const fakeUser = {
        nombres: manualForm.nombres,
        apellidos: manualForm.apellidos || '',
        email: authEmail || manualForm.email || `${manualForm.dni}@avgh.local`,
        authEmail,
        dni: manualForm.dni
      }
      const esAfiliado = ['afiliado'].includes(manualForm.tipoAsistente)
      await update(ref(db, `${DB_ROOT}/users/${uid}`), {
        ...fakeUser,
        rol: 'member',
        tipoPersona: 'natural',
        afiliado: esAfiliado,
        tipoAfiliacion: esAfiliado ? 'individual' : '',
        planAfiliacion: esAfiliado ? 'individual' : '',
        afiliadoDesde: esAfiliado ? Date.now() : null,
        fechaRegistro: Date.now()
      })
      await createInscriptionWithCapacity({
        uid,
        actividad: act,
        user: fakeUser,
        metodoPago: esGratis ? 'gratis' : manualForm.metodoPago,
        estado: pagado ? 'confirmada' : 'pendiente',
        monto: esGratis ? 0 : (pagado ? (Number(act?.precio) || 0) : 0),
        tipoAsistente: manualForm.tipoAsistente,
        afiliado: esAfiliado,
        planAfiliacion: esAfiliado ? 'individual' : '',
        validadaFecha: pagado ? Date.now() : null,
        presente: false
      })
      setMsg('✅ Inscripción manual registrada con éxito.')
      setManualForm({ nombres: '', apellidos: '', dni: '', email: '', tipoAsistente: 'regular', metodoPago: 'cash', pagado: true, actividadId: targetActId })
    } catch (err) {
      setMsg('⚠️ Ya te encuentras inscrito en esta actividad. No puedes duplicar la inscripción.')
    } finally {
      setBusy(false)
    }
  }

  const handleAffiliate = async (e) => {
    e.preventDefault()
    if (!affiliateForm.dni || !affiliateForm.nombres) {
      setAffMsg(t('home.requiredField'))
      return
    }
    const isJuridico = affiliateForm.tipoPersona === 'juridico' || affiliateForm.tipoAfiliacion === 'corporativo'
    const requiredBilling = isJuridico
      ? [
          ['nombreEmpresa', 'Nombre de la Empresa'],
          ['rif', 'RIF'],
          ['telefonoEmpresa', 'Teléfono de la empresa'],
          ['direccionFiscal', 'Dirección fiscal'],
          ['direccionOficina', 'Dirección de oficina para envío de factura'],
          ['contactoFacturaNombre', 'Contacto para recepción de factura'],
          ['contactoFacturaEmail', 'Correo del contacto de factura'],
          ['responsableNombre', 'Responsable de la inscripción'],
          ['responsableTelefono', 'Teléfono del responsable']
        ]
      : [
          ['direccionFiscal', 'Dirección fiscal'],
          ['contactoFacturaNombre', 'Nombre de contacto para factura'],
          ['contactoFacturaEmail', 'Correo de contacto para factura']
        ]
    const faltan = requiredBilling.filter(([key]) => !String(affiliateForm[key] || '').trim()).map(([, label]) => label)
    if (faltan.length) {
      setAffMsg(`⚠️ Completa los datos de facturación: ${faltan.join(', ')}.`)
      return
    }
    setAffBusy(true)
    setAffMsg('')
    try {
      const res = await registerManualUser({
        nombres: affiliateForm.nombres,
        apellidos: affiliateForm.apellidos || '',
        dni: affiliateForm.dni.trim(),
        email: affiliateForm.email || '',
        telefono: affiliateForm.telefono || '',
        tipoPersona: isJuridico ? 'juridico' : 'natural',
        nombreEmpresa: affiliateForm.nombreEmpresa || '',
        rif: affiliateForm.rif || '',
        telefonoEmpresa: affiliateForm.telefonoEmpresa || '',
        direccionFiscal: affiliateForm.direccionFiscal || '',
        direccionOficina: affiliateForm.direccionOficina || '',
        contactoFacturaNombre: affiliateForm.contactoFacturaNombre || '',
        contactoFacturaEmail: affiliateForm.contactoFacturaEmail || '',
        responsableNombre: affiliateForm.responsableNombre || '',
        responsableTelefono: affiliateForm.responsableTelefono || '',
        afiliado: true,
        tipoAfiliacion: affiliateForm.tipoAfiliacion,
        planAfiliacion: affiliateForm.tipoAfiliacion
      })
      setAffMsg(`✅ Afiliado registrado con éxito. Usuario creado (clave inicial: ${res.passwordInicial}).`)
      setAffiliateForm({
        nombres: '',
        apellidos: '',
        dni: '',
        email: '',
        telefono: '',
        tipoPersona: 'natural',
        tipoAfiliacion: 'individual',
        nombreEmpresa: '',
        rif: '',
        telefonoEmpresa: '',
        direccionFiscal: '',
        direccionOficina: '',
        contactoFacturaNombre: '',
        contactoFacturaEmail: '',
        responsableNombre: '',
        responsableTelefono: ''
      })
    } catch (err) {
      setAffMsg(err?.message === 'Este usuario ya está registrado.' ? '⚠️ Este usuario ya está registrado.' : (err?.message || t('admin.errorSave')))
    } finally {
      setAffBusy(false)
    }
  }

  const handleManualUser = async (e) => {
    e.preventDefault()
    if (!manualUserForm.dni || !manualUserForm.nombres) {
      setManualUserMsg(t('home.requiredField'))
      return
    }
    const isJuridico = manualUserForm.tipoPersona === 'juridico' || manualUserForm.tipoAfiliacion === 'corporativo'
    const requiredBilling = isJuridico
      ? [
          ['nombreEmpresa', 'Nombre de la Empresa'],
          ['rif', 'RIF'],
          ['telefonoEmpresa', 'Teléfono de la empresa'],
          ['direccionFiscal', 'Dirección fiscal'],
          ['direccionOficina', 'Dirección de oficina para envío de factura'],
          ['contactoFacturaNombre', 'Contacto para recepción de factura'],
          ['contactoFacturaEmail', 'Correo del contacto de factura'],
          ['responsableNombre', 'Responsable de la inscripción'],
          ['responsableTelefono', 'Teléfono del responsable']
        ]
      : [
          ['direccionFiscal', 'Dirección fiscal'],
          ['contactoFacturaNombre', 'Nombre de contacto para factura'],
          ['contactoFacturaEmail', 'Correo de contacto para factura']
        ]
    const faltan = requiredBilling.filter(([key]) => !String(manualUserForm[key] || '').trim()).map(([, label]) => label)
    if (faltan.length) {
      setManualUserMsg(`⚠️ Completa los datos de facturación: ${faltan.join(', ')}.`)
      return
    }
    setManualUserBusy(true)
    setManualUserMsg('')
    try {
      const res = await registerManualUser({
        nombres: manualUserForm.nombres,
        apellidos: manualUserForm.apellidos || '',
        dni: manualUserForm.dni.trim(),
        email: manualUserForm.email || '',
        telefono: manualUserForm.telefono || '',
        tipoPersona: isJuridico ? 'juridico' : 'natural',
        nombreEmpresa: manualUserForm.nombreEmpresa || '',
        rif: manualUserForm.rif || '',
        telefonoEmpresa: manualUserForm.telefonoEmpresa || '',
        direccionFiscal: manualUserForm.direccionFiscal || '',
        direccionOficina: manualUserForm.direccionOficina || '',
        contactoFacturaNombre: manualUserForm.contactoFacturaNombre || '',
        contactoFacturaEmail: manualUserForm.contactoFacturaEmail || '',
        responsableNombre: manualUserForm.responsableNombre || '',
        responsableTelefono: manualUserForm.responsableTelefono || '',
        cargo: manualUserForm.cargo || '',
        afiliado: manualUserForm.afiliado === true,
        tipoAfiliacion: manualUserForm.afiliado ? manualUserForm.tipoAfiliacion : '',
        planAfiliacion: manualUserForm.afiliado ? manualUserForm.tipoAfiliacion : ''
      })
      setManualUserMsg(`✅ Usuario registrado con éxito. Afiliado: ${manualUserForm.afiliado === true ? 'Sí' : 'No'}. Clave inicial: ${res.passwordInicial}.`)
      setManualUserForm({
        nombres: '',
        apellidos: '',
        dni: '',
        email: '',
        telefono: '',
        tipoPersona: 'natural',
        afiliado: false,
        tipoAfiliacion: 'individual',
        nombreEmpresa: '',
        rif: '',
        telefonoEmpresa: '',
        direccionFiscal: '',
        direccionOficina: '',
        contactoFacturaNombre: '',
        contactoFacturaEmail: '',
        responsableNombre: '',
        responsableTelefono: '',
        cargo: ''
      })
    } catch (err) {
      setManualUserMsg(err?.message === 'Este usuario ya está registrado.' ? '⚠️ Este usuario ya está registrado.' : (err?.message || t('admin.errorSave')))
    } finally {
      setManualUserBusy(false)
    }
  }

  const toggleAttendance = async (insc) => {
    if (!insc) return
    try {
      window.__avghAttendanceUpdateUntil = Date.now() + 2500
      if (diaAsistencia) {
        const dias = { ...(insc.asistenciaDias || {}) }
        const nuevo = !dias[diaAsistencia]
        const cualquierDia = Object.values({ ...dias, [diaAsistencia]: nuevo }).some(Boolean)
        await update(ref(db, `${DB_ROOT}/inscripciones/${insc.uid}/${insc.actividadId}`), {
          [`asistenciaDias/${diaAsistencia}`]: nuevo,
          presente: cualquierDia,
          fechaAsistencia: nuevo ? Date.now() : (insc.fechaAsistencia || null)
        })
      } else {
        const nuevo = !insc.presente
        await update(ref(db, `${DB_ROOT}/inscripciones/${insc.uid}/${insc.actividadId}`), {
          presente: nuevo,
          fechaAsistencia: nuevo ? Date.now() : (insc.fechaAsistencia || null)
        })
      }
      playBeep()
    } catch (err) {
      console.error('Error toggling attendance', err)
    }
  }

  return (
    <>
      {/* Control Visual de Aforo / Sillas por Curso */}
      <section className="panel" id="aforo">
        <div className="panel-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <FaChair />
            <h3>AFORO</h3>
          </div>
          <div className="btn-row">
            <button className={`btn btn-sm ${openPanel === 'asistencia' ? 'btn-primary' : 'btn-outline'}`} onClick={() => togglePanel('asistencia')}>
              <FaCircleCheck /> Listado de Asistencia
            </button>
            <button className={`btn btn-sm ${openPanel === 'inscripcion' ? 'btn-primary' : 'btn-outline'}`} onClick={() => togglePanel('inscripcion')}>
              <FaPlus /> Inscripción
            </button>
            <button className={`btn btn-sm ${openPanel === 'afiliacion' ? 'btn-primary' : 'btn-outline'}`} onClick={() => togglePanel('afiliacion')}>
              <FaUserCheck /> Afiliación Manual
            </button>
            <button className={`btn btn-sm ${openPanel === 'registro' ? 'btn-primary' : 'btn-outline'}`} onClick={() => togglePanel('registro')}>
              <FaUserPlus /> Registro Manual
            </button>
            <button className={`btn btn-sm ${openPanel === 'certificados' ? 'btn-primary' : 'btn-outline'}`} onClick={() => togglePanel('certificados')}>
              <FaAward /> Generador de Certificados
            </button>
          </div>
        </div>

        <div className="field-row dash-filter-row">
          <label className="field-label">
            <span>SELECCIONAR CURSO, TALLER O EVENTO</span>
            <select
              className="input"
              value={effectiveActId}
              onChange={(e) => setSelectedActId(e.target.value)}
            >
              <option value="">— Selecciona un evento —</option>
              {actividades.map((a) => (
                <option key={a.id} value={a.id}>
                  {localize(a.titulo, lang)} ({t(`type.${a.tipo}`)}) · Cupo: {a.cupo || 100}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            <span>PERÍODO DEL ANÁLISIS</span>
            <select className="input" value={periodMonths} onChange={(e) => setPeriodMonths(Number(e.target.value))}>
              <option value={6}>Últimos 6 meses</option>
              <option value={12}>Últimos 12 meses</option>
              <option value={0}>Todo el tiempo</option>
            </select>
          </label>
        </div>

        {!effectiveActId ? (
          <div className="panel-empty">
            <p>Selecciona un curso, taller o evento para ver sus sillas y el listado de asistencia.</p>
          </div>
        ) : (
        <div className="aforo-layout">
          <div className="aforo-stats">
            <div className="aforo-stat-item is-total">
              <span className="dot" />
              <div>
                <strong>{courseInscripciones.length}</strong>
                <small>Inscritos en el evento</small>
              </div>
            </div>
            <div className="aforo-stat-item is-validated">
              <span className="dot" />
              <div>
                <strong>{stats.validated}</strong>
                <small>Asistentes Presentes (Verde)</small>
              </div>
            </div>
            <div className="aforo-stat-item is-free">
              <span className="dot" />
              <div>
                <strong>{stats.free}</strong>
                <small>Sillas Libres / Por Llegar (Gris)</small>
              </div>
            </div>
            <div className="aforo-stat-item is-pending">
              <span className="dot" />
              <div>
                <strong>{cupoNum > 0 ? Math.max(0, cupoNum - courseInscripciones.filter((i) => i.listaEspera !== true && i.estado !== 'rechazada').length) : '∞'}</strong>
                <small>Cupos disponibles</small>
              </div>
            </div>
            <div className="aforo-stat-item is-guest">
              <span className="dot" />
              <div>
                <strong>{courseInscripciones.filter((i) => i.listaEspera === true && i.estado !== 'rechazada').length}</strong>
                <small>En lista de espera</small>
              </div>
            </div>
          </div>

          <div className="seats-grid">
            {seats.map((s) => (
              <div
                key={s.id}
                className={`seat-box seat-${s.status}`}
                title={s.ins ? `${s.ins.user?.nombres || 'Asistente'} ${s.ins.user?.apellidos || ''} (${s.ins.tipoAsistente || 'regular'})` : 'Silla libre'}
              >
                <FaChair />
              </div>
            ))}
          </div>

          {/* Listado rápido de asistencia para marcar con un click */}
          {openPanel === 'asistencia' && (
          <div style={{ marginTop: '20px' }}>
            <h4 style={{ fontSize: '15px', marginBottom: '10px' }}>Listado de Asistencia del Evento (Marcar / Desmarcar Asistencia)</h4>
            <div className="btn-row" style={{ marginBottom: '12px', flexWrap: 'wrap' }}>
              <input
                type="text"
                className="input"
                style={{ maxWidth: '360px' }}
                placeholder="Buscar por cédula, nombre, apellido, correo o empresa..."
                value={asistenciaSearch}
                onChange={(e) => setAsistenciaSearch(e.target.value)}
                aria-label="Buscar en lista de asistencia"
              />
              <select
                className="input"
                style={{ maxWidth: '230px' }}
                value={asistenciaSort}
                onChange={(e) => setAsistenciaSort(e.target.value)}
                aria-label="Ordenar lista de asistencia"
              >
                <option value="nombre-asc">Orden: Nombre A-Z</option>
                <option value="nombre-desc">Orden: Nombre Z-A</option>
                <option value="empresa">Orden: Por empresa</option>
                <option value="tipo">Orden: Por tipo de asistente</option>
              </select>
              <select
                className="input"
                style={{ maxWidth: '210px' }}
                value={asistenciaTipo}
                onChange={(e) => setAsistenciaTipo(e.target.value)}
                aria-label="Filtrar por tipo de asistente"
              >
                <option value="all">Todos los tipos</option>
                <option value="regular">Asistentes</option>
                <option value="facilitador">Facilitadores</option>
                <option value="invitado">Invitados</option>
                <option value="junta">Junta Directiva</option>
                <option value="exonerado">Exonerados</option>
                <option value="patrocinio">Patrocinio</option>
              </select>
              {diasEvento.length > 0 && (
                <select
                  className="input"
                  style={{ maxWidth: '190px' }}
                  value={diaAsistencia}
                  onChange={(e) => setAsistenciaDia(e.target.value)}
                  aria-label="Día de la asistencia"
                >
                  {diasEvento.map((dia) => (
                    <option key={dia} value={dia}>{formatDate(dia, lang)}</option>
                  ))}
                </select>
              )}
            </div>
            <p className="auth-hint" style={{ marginBottom: '8px' }}>
              Mostrando {attendanceList.length} de {courseInscripciones.length} inscritos
            </p>
            {attendanceList.length === 0 ? (
              <p className="auth-hint">No hay inscritos que coincidan con la búsqueda.</p>
            ) : (
              <ul className="list">
                {attendanceList.map((ins) => {
                  const isPresent = ins.presente === true
                  return (
                    <li key={`${ins.uid}-${ins.actividadId}`} className="list-item flex-wrap">
                      <div className="list-main">
                        <strong>{ins.user?.nombres || 'Participante'} {ins.user?.apellidos || ''}</strong>
                        <span className="list-sub">
                          Cédula: {ins.user?.dni || '—'} · Tipo: {ins.tipoAsistente || 'regular'} · Pago: {ins.estado}
                        </span>
                        {diasEvento.length > 1 && (
                          <span className="list-sub">
                            Días: {diasEvento.map((d) => `${formatDate(d, lang)} ${ins.asistenciaDias?.[d] ? '✅' : '⬜'}`).join(' · ')}
                          </span>
                        )}
                      </div>
                      <div className="profile-insc-actions">
                        {ins.listaEspera === true && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              await update(ref(db, `${DB_ROOT}/inscripciones/${ins.uid}/${ins.actividadId}`), {
                                listaEspera: false,
                                estado: 'confirmada'
                              })
                            }}
                          >
                            <FaCheck /> Confirmar (pasa a lista)
                          </button>
                        )}
                        {(() => {
                          const dayDone = diaAsistencia ? ins.asistenciaDias?.[diaAsistencia] === true : isPresent
                          return (
                            <span className={`badge badge-${dayDone ? 'Confirmada' : 'pendiente'}`}>
                              {ins.listaEspera === true ? '📋 Lista de espera' : dayDone ? '✅ Presente (En Sala)' : '⏳ Pendiente de Llegada'}
                            </span>
                          )
                        })()}
                        {(() => {
                          const dayDone = diaAsistencia ? ins.asistenciaDias?.[diaAsistencia] === true : isPresent
                          return (
                            <button
                              type="button"
                              className={`btn btn-sm ${dayDone ? 'btn-outline' : 'btn-primary'}`}
                              onClick={() => toggleAttendance(ins)}
                            >
                              {dayDone ? <><FaXmark /> {diasEvento.length > 1 ? 'Desmarcar día' : 'Marcar Ausente'}</> : <><FaCheck /> {diasEvento.length > 1 ? 'Marcar día' : 'Marcar Asistencia'}</>}
                            </button>
                          )
                        })()}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          )}
        </div>
        )}

      </section>

      {/* Análisis de datos (opción A) */}
      <AdminAnalytics
        inscripciones={inscripciones}
        facturas={facturas}
        users={users}
        actividades={actividades}
        selectedActId={effectiveActId}
        periodMonths={periodMonths}
        onSelectAct={(id) => {
          setSelectedActId(id)
          document.getElementById('aforo')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }}
      />

      {/* Inscripción Manual / Mismo Día */}
      {openPanel === 'inscripcion' && (
      <section className="panel">
        <div className="panel-head">
          <FaPlus />
          <h3>Inscripción</h3>
        </div>

        <form className="form form-pad" onSubmit={handleManualEnroll}>
          <div className="field-label">
            <span>Inscripción</span>
            <select
              className="input"
              value={manualForm.actividadId}
              onChange={(e) => setManualForm({ ...manualForm, actividadId: e.target.value })}
              required
            >
              {actividades.map((a) => (
                <option key={a.id} value={a.id}>
                  {localize(a.titulo, lang)}
                </option>
              ))}
            </select>
          </div>

          <div className="field-row">
            <label className="field-label">
              <span>{t('home.firstName')}</span>
              <input
                className="input"
                value={manualForm.nombres}
                onChange={(e) => setManualForm({ ...manualForm, nombres: e.target.value })}
                required
              />
            </label>
            <label className="field-label">
              <span>{t('home.lastName')}</span>
              <input
                className="input"
                value={manualForm.apellidos}
                onChange={(e) => setManualForm({ ...manualForm, apellidos: e.target.value })}
              />
            </label>
          </div>

          <div className="field-row">
            <label className="field-label">
              <span>{t('profile.dni')}</span>
              <input
                className="input"
                value={manualForm.dni}
                onChange={(e) => setManualForm({ ...manualForm, dni: e.target.value })}
                required
              />
            </label>
            <label className="field-label">
              <span>{t('home.email')}</span>
              <input
                type="email"
                className="input"
                value={manualForm.email}
                onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
              />
            </label>
          </div>

          <label className="field-label">
            <span>{t('admin.attendeeType') || 'Tipo de Asistente'}</span>
            <select
              className="input"
              value={manualForm.tipoAsistente}
              onChange={(e) => setManualForm({ ...manualForm, tipoAsistente: e.target.value })}
            >
              <option value="regular">Regular / Pagado</option>
              <option value="afiliado">Afiliado</option>
              <option value="noafiliado">No Afiliado</option>
              <option value="invitado">Invitado (Azul)</option>
              <option value="junta">Junta Directiva</option>
              <option value="facilitador">Facilitador</option>
              <option value="exonerado">Exonerado / Apartado (Naranja)</option>
              <option value="patrocinio">Patrocinio</option>
            </select>
          </label>

          <div className="field-row">
            <label className="field-label">
              <span>Método de pago</span>
              <select
                className="input"
                value={manualForm.metodoPago}
                onChange={(e) => setManualForm({ ...manualForm, metodoPago: e.target.value })}
              >
                <option value="cash">Efectivo</option>
                <option value="transfer">Transferencia</option>
                <option value="mobile">Pago móvil</option>
                <option value="binance">Binance Pay</option>
                <option value="card">Tarjeta</option>
              </select>
            </label>
            <label className="field-label">
              <span>¿Está pagado?</span>
              <select
                className="input"
                value={manualForm.pagado ? 'si' : 'no'}
                onChange={(e) => setManualForm({ ...manualForm, pagado: e.target.value === 'si' })}
              >
                <option value="si">Sí, pagado</option>
                <option value="no">No pagado (pendiente)</option>
              </select>
            </label>
          </div>
          <p className="auth-hint">
            El estado se refleja en la factura: pagado → <strong>completada</strong>; no pagado → <strong>pendiente</strong>.
            Los tipos exonerado, invitado, junta y facilitador son siempre gratuitos.
          </p>

          {msg && <p className="form-success">{msg}</p>}

          <div className="btn-row" style={{ marginTop: '14px' }}>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? '...' : <><FaPlus /> Inscribir Participante</>}
            </button>
          </div>
        </form>
      </section>
      )}

      {/* Módulo de Afiliación Manual por el Administrador */}
      {openPanel === 'afiliacion' && (
      <section className="panel">
        <div className="panel-head">
          <FaUserCheck />
          <h3>Afiliación Manual de Miembro (Admin)</h3>
        </div>
        <p className="auth-hint">Registra y otorga estatus de afiliado activo directamente a un nuevo miembro desde el panel.</p>

        <form className="form form-pad" onSubmit={handleAffiliate}>
          <div className="field-row">
            <label className="field-label">
              <span>Tipo de Persona</span>
              <select
                className="input"
                value={affiliateForm.tipoPersona}
                onChange={(e) => {
                  const tipoPersona = e.target.value
                  setAffiliateForm({ ...affiliateForm, tipoPersona, tipoAfiliacion: tipoPersona === 'juridico' ? 'corporativo' : 'individual' })
                }}
              >
                <option value="natural">Natural</option>
                <option value="juridico">Jurídico / Empresa</option>
              </select>
            </label>
            <label className="field-label">
              <span>Plan de afiliación</span>
              <select
                className="input"
                value={affiliateForm.tipoAfiliacion}
                onChange={(e) => {
                  const tipoAfiliacion = e.target.value
                  setAffiliateForm({ ...affiliateForm, tipoAfiliacion, tipoPersona: tipoAfiliacion === 'corporativo' ? 'juridico' : 'natural' })
                }}
              >
                <option value="individual">Individual</option>
                <option value="corporativo">Corporativo</option>
              </select>
            </label>
          </div>

          {affiliateForm.tipoPersona === 'juridico' && (
            <>
              <div className="field-row">
                <label className="field-label">
                  <span>Nombre de la Empresa</span>
                  <input
                    className="input"
                    value={affiliateForm.nombreEmpresa}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, nombreEmpresa: e.target.value })}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>RIF</span>
                  <input
                    className="input"
                    value={affiliateForm.rif}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, rif: e.target.value })}
                    required
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Teléfono de la empresa</span>
                  <input
                    className="input"
                    value={affiliateForm.telefonoEmpresa}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, telefonoEmpresa: e.target.value })}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>Dirección fiscal</span>
                  <input
                    className="input"
                    value={affiliateForm.direccionFiscal}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, direccionFiscal: e.target.value })}
                    required
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Dirección de oficina (envío de factura)</span>
                  <input
                    className="input"
                    value={affiliateForm.direccionOficina}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, direccionOficina: e.target.value })}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>Contacto para recepción de factura</span>
                  <input
                    className="input"
                    value={affiliateForm.contactoFacturaNombre}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, contactoFacturaNombre: e.target.value })}
                    required
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Correo del contacto de factura</span>
                  <input
                    type="email"
                    className="input"
                    value={affiliateForm.contactoFacturaEmail}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, contactoFacturaEmail: e.target.value })}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>Responsable de la inscripción</span>
                  <input
                    className="input"
                    value={affiliateForm.responsableNombre}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, responsableNombre: e.target.value })}
                    required
                  />
                </label>
              </div>
              <label className="field-label">
                <span>Teléfono del responsable</span>
                <input
                  className="input"
                  value={affiliateForm.responsableTelefono}
                  onChange={(e) => setAffiliateForm({ ...affiliateForm, responsableTelefono: e.target.value })}
                  required
                />
              </label>
            </>
          )}

          {affiliateForm.tipoPersona !== 'juridico' && (
            <>
              <div className="field-row">
                <label className="field-label">
                  <span>RIF (opcional)</span>
                  <input
                    className="input"
                    value={affiliateForm.rif}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, rif: e.target.value })}
                  />
                </label>
                <label className="field-label">
                  <span>Dirección fiscal *</span>
                  <input
                    className="input"
                    value={affiliateForm.direccionFiscal}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, direccionFiscal: e.target.value })}
                    required
                  />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Nombre de contacto para factura *</span>
                  <input
                    className="input"
                    value={affiliateForm.contactoFacturaNombre}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, contactoFacturaNombre: e.target.value })}
                    required
                  />
                </label>
                <label className="field-label">
                  <span>Correo de contacto para factura *</span>
                  <input
                    type="email"
                    className="input"
                    value={affiliateForm.contactoFacturaEmail}
                    onChange={(e) => setAffiliateForm({ ...affiliateForm, contactoFacturaEmail: e.target.value })}
                    required
                  />
                </label>
              </div>
            </>
          )}

          <div className="field-row">
            <label className="field-label">
              <span>{t('home.firstName')}</span>
              <input
                className="input"
                value={affiliateForm.nombres}
                onChange={(e) => setAffiliateForm({ ...affiliateForm, nombres: e.target.value })}
                required
              />
            </label>
            <label className="field-label">
              <span>{t('home.lastName')}</span>
              <input
                className="input"
                value={affiliateForm.apellidos}
                onChange={(e) => setAffiliateForm({ ...affiliateForm, apellidos: e.target.value })}
              />
            </label>
          </div>

          <div className="field-row">
            <label className="field-label">
              <span>{t('profile.dni')}</span>
              <input
                className="input"
                value={affiliateForm.dni}
                onChange={(e) => setAffiliateForm({ ...affiliateForm, dni: e.target.value })}
                required
              />
            </label>
            <label className="field-label">
              <span>Teléfono</span>
              <input
                className="input"
                value={affiliateForm.telefono}
                onChange={(e) => setAffiliateForm({ ...affiliateForm, telefono: e.target.value })}
              />
            </label>
          </div>

          <label className="field-label">
            <span>{t('home.email')}</span>
            <input
              type="email"
              className="input"
              value={affiliateForm.email}
              onChange={(e) => setAffiliateForm({ ...affiliateForm, email: e.target.value })}
            />
          </label>

          {affMsg && <p className="form-success">{affMsg}</p>}

          <div className="btn-row" style={{ marginTop: '14px' }}>
            <button className="btn btn-primary" disabled={affBusy}>
              {affBusy ? '...' : <><FaUserCheck /> Registrar Afiliado</>}
            </button>
          </div>
        </form>
      </section>
      )}

      {/* Registro Manual de Usuario (Admin) */}
      {openPanel === 'registro' && (
      <section className="panel">
        <div className="panel-head">
          <FaUserPlus />
          <h3>Registro Manual de Usuario (Admin)</h3>
        </div>
        <p className="auth-hint">Registra un usuario nuevo en el sistema. Si ya existe con la misma cédula/RIF o correo, no se crea duplicado: el admin verá el mensaje “Este usuario ya está registrado”.</p>

        <form className="form form-pad" onSubmit={handleManualUser}>
          <div className="field-row">
            <label className="field-label">
              <span>Tipo de Persona</span>
              <select
                className="input"
                value={manualUserForm.tipoPersona}
                onChange={(e) => {
                  const tipoPersona = e.target.value
                  setManualUserForm({ ...manualUserForm, tipoPersona, tipoAfiliacion: tipoPersona === 'juridico' ? 'corporativo' : 'individual' })
                }}
              >
                <option value="natural">Natural</option>
                <option value="juridico">Jurídico / Empresa</option>
              </select>
            </label>
            <label className="field-label">
              <span>Plan de afiliación</span>
              <select
                className="input"
                value={manualUserForm.tipoAfiliacion}
                onChange={(e) => {
                  const tipoAfiliacion = e.target.value
                  setManualUserForm({ ...manualUserForm, tipoAfiliacion, tipoPersona: tipoAfiliacion === 'corporativo' ? 'juridico' : 'natural' })
                }}
              >
                <option value="individual">Individual</option>
                <option value="corporativo">Corporativo</option>
              </select>
            </label>
            <label className="field-label">
              <span>¿Afiliado?</span>
              <select
                className="input"
                value={manualUserForm.afiliado ? 'si' : 'no'}
                onChange={(e) => setManualUserForm({ ...manualUserForm, afiliado: e.target.value === 'si' })}
              >
                <option value="si">Sí</option>
                <option value="no">No</option>
              </select>
            </label>
          </div>

          {manualUserForm.tipoPersona === 'juridico' && (
            <>
              <div className="field-row">
                <label className="field-label">
                  <span>Nombre de la Empresa</span>
                  <input className="input" value={manualUserForm.nombreEmpresa} onChange={(e) => setManualUserForm({ ...manualUserForm, nombreEmpresa: e.target.value })} required />
                </label>
                <label className="field-label">
                  <span>RIF</span>
                  <input className="input" value={manualUserForm.rif} onChange={(e) => setManualUserForm({ ...manualUserForm, rif: e.target.value })} required />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Teléfono de la empresa</span>
                  <input className="input" value={manualUserForm.telefonoEmpresa} onChange={(e) => setManualUserForm({ ...manualUserForm, telefonoEmpresa: e.target.value })} required />
                </label>
                <label className="field-label">
                  <span>Dirección fiscal</span>
                  <input className="input" value={manualUserForm.direccionFiscal} onChange={(e) => setManualUserForm({ ...manualUserForm, direccionFiscal: e.target.value })} required />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Dirección de oficina (envío de factura)</span>
                  <input className="input" value={manualUserForm.direccionOficina} onChange={(e) => setManualUserForm({ ...manualUserForm, direccionOficina: e.target.value })} required />
                </label>
                <label className="field-label">
                  <span>Contacto para recepción de factura</span>
                  <input className="input" value={manualUserForm.contactoFacturaNombre} onChange={(e) => setManualUserForm({ ...manualUserForm, contactoFacturaNombre: e.target.value })} required />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Correo del contacto de factura</span>
                  <input type="email" className="input" value={manualUserForm.contactoFacturaEmail} onChange={(e) => setManualUserForm({ ...manualUserForm, contactoFacturaEmail: e.target.value })} required />
                </label>
                <label className="field-label">
                  <span>Responsable de la inscripción</span>
                  <input className="input" value={manualUserForm.responsableNombre} onChange={(e) => setManualUserForm({ ...manualUserForm, responsableNombre: e.target.value })} required />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Teléfono del responsable</span>
                  <input className="input" value={manualUserForm.responsableTelefono} onChange={(e) => setManualUserForm({ ...manualUserForm, responsableTelefono: e.target.value })} required />
                </label>
                <label className="field-label">
                  <span>Cargo</span>
                  <input className="input" value={manualUserForm.cargo} onChange={(e) => setManualUserForm({ ...manualUserForm, cargo: e.target.value })} />
                </label>
              </div>
            </>
          )}

          {manualUserForm.tipoPersona !== 'juridico' && (
            <>
              <div className="field-row">
                <label className="field-label">
                  <span>RIF (opcional)</span>
                  <input className="input" value={manualUserForm.rif} onChange={(e) => setManualUserForm({ ...manualUserForm, rif: e.target.value })} />
                </label>
                <label className="field-label">
                  <span>Dirección fiscal *</span>
                  <input className="input" value={manualUserForm.direccionFiscal} onChange={(e) => setManualUserForm({ ...manualUserForm, direccionFiscal: e.target.value })} required />
                </label>
              </div>
              <div className="field-row">
                <label className="field-label">
                  <span>Nombre de contacto para factura *</span>
                  <input className="input" value={manualUserForm.contactoFacturaNombre} onChange={(e) => setManualUserForm({ ...manualUserForm, contactoFacturaNombre: e.target.value })} required />
                </label>
                <label className="field-label">
                  <span>Correo de contacto para factura *</span>
                  <input type="email" className="input" value={manualUserForm.contactoFacturaEmail} onChange={(e) => setManualUserForm({ ...manualUserForm, contactoFacturaEmail: e.target.value })} required />
                </label>
              </div>
            </>
          )}

          <div className="field-row">
            <label className="field-label">
              <span>{t('home.firstName')}</span>
              <input className="input" value={manualUserForm.nombres} onChange={(e) => setManualUserForm({ ...manualUserForm, nombres: e.target.value })} required />
            </label>
            <label className="field-label">
              <span>{t('home.lastName')}</span>
              <input className="input" value={manualUserForm.apellidos} onChange={(e) => setManualUserForm({ ...manualUserForm, apellidos: e.target.value })} />
            </label>
          </div>

          <div className="field-row">
            <label className="field-label">
              <span>{t('profile.dni')}</span>
              <input className="input" value={manualUserForm.dni} onChange={(e) => setManualUserForm({ ...manualUserForm, dni: e.target.value })} required />
            </label>
            <label className="field-label">
              <span>Teléfono</span>
              <input className="input" value={manualUserForm.telefono} onChange={(e) => setManualUserForm({ ...manualUserForm, telefono: e.target.value })} />
            </label>
          </div>

          <label className="field-label">
            <span>{t('home.email')}</span>
            <input type="email" className="input" value={manualUserForm.email} onChange={(e) => setManualUserForm({ ...manualUserForm, email: e.target.value })} />
          </label>

          {manualUserMsg && <p className="form-success">{manualUserMsg}</p>}

          <div className="btn-row" style={{ marginTop: '14px' }}>
            <button className="btn btn-primary" disabled={manualUserBusy}>
              {manualUserBusy ? '...' : <><FaUserPlus /> Registrar Usuario</>}
            </button>
          </div>
        </form>
      </section>
      )}

      {/* Generador de Certificados */}
      {openPanel === 'certificados' && (
      <section className="panel">
        <div className="panel-head">
          <FaAward />
          <h3>Generador de Certificados</h3>
        </div>
        <p className="auth-hint">Genera certificados para los asistentes que confirmaron su asistencia.</p>

        <div className="field-row" style={{ marginBottom: '14px' }}>
          <label className="field-label">
            <span>Curso / Evento</span>
            <select className="input" value={certActIdEff} onChange={(e) => setCertActId(e.target.value)}>
              {actividades.map((a) => (
                <option key={a.id} value={a.id}>{localize(a.titulo, lang)}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            <span>Ordenar participantes</span>
            <select className="input" value={certSort} onChange={(e) => setCertSort(e.target.value)}>
              <option value="nombre-asc">Nombre A-Z</option>
              <option value="nombre-desc">Nombre Z-A</option>
            </select>
          </label>
        </div>

        <div className="cert-template-editor">
          <div className="panel-head">
            <FaAward />
            <h4>Plantilla general del certificado</h4>
          </div>
          <p className="auth-hint">
            Edita una sola vez el modelo. Al emitir en lote, cada participante recibe sus propios nombre y cédula con este contenido.
          </p>
          <div className="field-row">
            <label className="field-label">
              <span>Razón / Título</span>
              <input className="input" value={certTemplate.titulo} onChange={(e) => setTemplateField('titulo', e.target.value)} />
            </label>
            <label className="field-label">
              <span>Fecha</span>
              <input className="input" type="date" value={certTemplate.fecha} onChange={(e) => setTemplateField('fecha', e.target.value)} />
            </label>
          </div>
          <div className="field-row">
            <label className="field-label">
              <span>Duración</span>
              <input className="input" value={certTemplate.duracion} onChange={(e) => setTemplateField('duracion', e.target.value)} />
            </label>
            <label className="field-label">
              <span>Modalidad</span>
              <input className="input" value={certTemplate.modalidad} onChange={(e) => setTemplateField('modalidad', e.target.value)} />
            </label>
          </div>
          <LinesEditor
            label="Contenido del programa (un módulo por línea)"
            value={certTemplate.contenido}
            onChange={(v) => setTemplateField('contenido', v)}
            placeholder="Ej. Módulo 1: Introducción"
            addLabel="Agregar módulo"
          />
          <label className="field-label">
            <span>Objetivo general</span>
            <textarea className="input textarea" rows={2} value={certTemplate.objetivo} onChange={(e) => setTemplateField('objetivo', e.target.value)} />
          </label>
          <LinesEditor
            label="Facilitadores (uno por línea)"
            value={certTemplate.facilitador}
            onChange={(v) => setTemplateField('facilitador', v)}
            placeholder="Ej. Nombre del facilitador"
            addLabel="Agregar facilitador"
          />
          <div className="btn-row" style={{ flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={loadTemplateFromActivity}>
              Cargar datos del evento
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={saveTemplate}>
              Guardar plantilla
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={emitAllCertificates} disabled={bulkBusy}>
              <FaAward /> {bulkBusy ? 'Procesando...' : 'Emitir certificados en lote'}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={applyTemplateToIssued} disabled={bulkBusy}>
              Aplicar plantilla a emitidos
            </button>
          </div>
          {templateMsg && <p className="auth-hint">{templateMsg}</p>}
          {bulkMsg && <p className="auth-hint">{bulkMsg}</p>}
        </div>

        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Participante</th>
                <th>Cédula</th>
                <th>Tipo de Asistente</th>
                <th>Asistencia</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {certAttendees.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <p className="auth-hint">Sin asistentes registrados para este curso / evento.</p>
                  </td>
                </tr>
              ) : (
                certSorted.map((r) => (
                  <tr key={`${r.uid}-${r.actividadId}`}>
                    <td>
                      <div className="admin-student">
                        <strong>{r.user?.nombres || ''} {r.user?.apellidos || ''}</strong>
                        <small>{r.user?.email}</small>
                      </div>
                    </td>
                    <td>{r.user?.dni || r.user?.cedula || '—'}</td>
                    <td>{certBadge(r.tipoAsistente)}</td>
                    <td>{r.presente === true ? '✅ Presente' : '⏳ Por llegar'}</td>
                    <td>
                      {r.presente === true && certCanIssue(r.tipoAsistente) ? (
                        <button className="btn btn-outline btn-sm" onClick={() => setCertRow(r)}>
                          <FaAward /> Generar certificado
                        </button>
                      ) : (
                        <span className="auth-hint">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
      )}

      {/* Encuestas de satisfacción */}
      <section className="panel">
        <div className="panel-head">
          <FaAward />
          <h3>Encuestas de satisfacción</h3>
        </div>
        {loadingSurvey ? (
          <div className="loading">{t('cat.loading')}</div>
        ) : filteredSurvey.length === 0 ? (
          <div className="panel-empty">
            <p>Aún no hay respuestas de encuestas.</p>
          </div>
        ) : (
          <>
            <p className="auth-hint">
              {filteredSurvey.length} respuesta(s) · Promedio general:{' '}
              <strong>
                {(() => {
                  const all = SURVEY_QUESTIONS.map((q) => surveyTotals[q.id]).filter((x) => x.count)
                  return all.length ? (all.reduce((a, b) => a + b.avg, 0) / all.length).toFixed(2) : '—'
                })()} / 4
              </strong>
            </p>
            <div className="survey-metrics">
              {SURVEY_QUESTIONS.map((q) => {
                const m = surveyTotals[q.id]
                const pct = m.count ? Math.round((m.avg / 4) * 100) : 0
                return (
                  <div className="survey-metric" key={q.id}>
                    <div className="survey-metric-head">
                      <span>{q.text}</span>
                      <strong>{m.count ? `${m.avg.toFixed(2)} / 4` : '—'}</strong>
                    </div>
                    <div className="survey-metric-bar">
                      <div className="survey-metric-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <small>{m.count} respuesta(s)</small>
                  </div>
                )
              })}
            </div>

            <h4 style={{ marginTop: '18px' }}>Comentarios y sugerencias</h4>
            <ul className="list">
              {filteredSurvey.filter((r) => r.comentarios && Object.values(r.comentarios).some((c) => c && c.trim())).map((r) => (
                <li key={`${r.actividadId}-${r.uid}`} className="list-item">
                  <div className="list-main">
                    <strong>{r.user?.nombres} {r.user?.apellidos}</strong>
                    {Object.entries(r.comentarios).filter(([, c]) => c && c.trim()).map(([k, c]) => (
                      <span className="list-sub" key={k}>{c}</span>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {certRow && (
        <CertificateModal
          user={certRow.user}
          insc={certRow}
          act={actividades.find((a) => a.id === certRow.actividadId)}
          mode="admin"
          onClose={() => setCertRow(null)}
        />
      )}
    </>
  )
}