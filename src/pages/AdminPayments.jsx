import { useMemo, useState } from 'react'
import { FaSackDollar, FaFileInvoice, FaTrash, FaCheck, FaFilePdf, FaMagnifyingGlass } from 'react-icons/fa6'
import { useLang } from '../i18n'
import { useAllFacturas, deleteInvoice, setInscripcionEstado, deleteInscriptionsAndInvoicesBulk, useAllInscripciones, useAllUsers, useActivities, useAllCompaniesEmployees } from '../data/useData'
import { ref, update } from 'firebase/database'
import { db, DB_ROOT } from '../firebase'
import { formatDate } from '../components/ActivityCard'
import { localize } from '../utils/localized'
import { CURRENCY } from '../config'
import { getReceipt, isPdfReceipt, viewReceipt, downloadReceipt } from '../utils/receiptFile'
import { downloadFiscalDataPDF } from '../utils/fiscalPdf'

const paymentLabels = {
  transfer: 'insc.payment.transfer',
  mobile: 'insc.payment.mobile',
  cash: 'insc.payment.cash',
  card: 'insc.payment.card',
  zelle: 'Zelle',
  binance: 'Binance'
}

function clientName(user) {
  const full = `${user?.nombres || ''} ${user?.apellidos || ''}`.trim()
  if (user?.tipoPersona === 'juridico') return user.nombreEmpresa || full || user?.email || user?.dni || 'Participante Excel'
  return full || user?.email || user?.dni || 'Participante Excel'
}

function monthKey(ts) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(key, lang) {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(lang === 'es' ? 'es-ES' : 'en-US', {
    month: 'long',
    year: 'numeric'
  })
}

function normalizeText(v) {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function startOfWeekOffset(offset) {
  const d = new Date()
  const day = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - day - 7 * offset)
  d.setHours(0, 0, 0, 0)
  return d
}

function FacturaBadge({ estado }) {
  const { t } = useLang()
  const pagada = estado === 'completada' || estado === 'aprobada'
  const cls =
    pagada ? 'completada' : estado === 'rechazada' ? 'Rechazada' : 'pendiente'
  const key =
    pagada
      ? 'insc.statusCompletada'
      : estado === 'rechazada'
        ? 'insc.statusRechazada'
        : 'insc.statusPendiente'
  return <span className={`badge badge-${cls}`}>{t(key)}</span>
}

export default function AdminPayments() {
  const { t, lang } = useLang()
  const { rows, loading, error } = useAllFacturas()
  const { rows: allInsc } = useAllInscripciones()
  const { items: users } = useAllUsers()
  const { items: actividades } = useActivities()
  const { employees: allEmployees } = useAllCompaniesEmployees()
  const [week, setWeek] = useState('all')
  const [month, setMonth] = useState('all')
  const [onlyWithReceipt, setOnlyWithReceipt] = useState(false)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState({})
  const [deleting, setDeleting] = useState(false)
  const [bulkMsg, setBulkMsg] = useState('')

  const exportFiscal = (r) => {
    const person = users.find((u) => u.uid === r.uid) || r.user || {}
    const act = actividades.find((a) => a.id === r.actividadId)
    const actName = act ? (localize(act.titulo, lang) || r.actividadId) : (r.factura?.concepto?.[lang] || r.factura?.concepto || '')
    const isCompany = person?.tipoPersona === 'juridico' || person?.tipoAfiliacion === 'corporativo'
    const companyName = (person?.nombreEmpresa || person?.empresa || '').toLowerCase().trim()
    const companyEmployees = isCompany
      ? allEmployees.filter((e) => {
          const empCompany = (e.empresaNombre || '').toLowerCase().trim()
          return companyName && empCompany && empCompany === companyName
        })
      : []
    const empDnis = new Set(companyEmployees.map((e) => String(e.dni || '').replace(/\D/g, '')))
    const employeeInscriptions = isCompany
      ? allInsc
          .filter((i) => empDnis.has(String(i.user?.dni || i.user?.cedula || '').replace(/\D/g, '')))
          .map((i) => {
            const a = actividades.find((x) => x.id === i.actividadId)
            return { ...i, actividadNombre: a ? localize(a.titulo, lang) : i.actividadId }
          })
      : []
    downloadFiscalDataPDF({
      person,
      factura: r.factura,
      inscripcion: r.actividadId ? { actividadId: r.actividadId, estado: r.estado || r.factura?.estado } : null,
      actividad: actName,
      employees: companyEmployees,
      employeeInscriptions
    })
  }

  const removeInvoice = async (uid, facturaId) => {
    if (!window.confirm('¿Eliminar esta factura definitivamente?')) return
    try {
      await deleteInvoice(uid, facturaId)
    } catch {
      alert(t('admin.errorSave'))
    }
  }

  const markPaid = async (r) => {
    if (!window.confirm('¿Marcar esta factura como pagada y confirmar la inscripción?')) return
    try {
      if (r.actividadId) {
        await setInscripcionEstado({ uid: r.uid, actividadId: r.actividadId, estado: 'confirmada', confirmarPago: true })
      } else {
        await update(ref(db, `${DB_ROOT}/facturas/${r.uid}/${r.facturaId}`), {
          estado: 'completada',
          validadaFecha: Date.now()
        })
      }
    } catch {
      alert(t('admin.errorSave'))
    }
  }

  const months = useMemo(() => {
    const set = new Set()
    rows.forEach((r) => {
      if (r.factura?.fecha) set.add(monthKey(r.factura.fecha))
    })
    return Array.from(set).sort((a, b) => (a > b ? -1 : 1))
  }, [rows])

  const inWeek = (ts) => {
    if (week === 'all') return true
    const d = new Date(ts)
    const startCur = startOfWeekOffset(0)
    const startPrev = startOfWeekOffset(1)
    if (week === 'current') return d >= startCur && d < new Date(startCur.getTime() + 7 * 864e5)
    return d >= startPrev && d < startCur
  }

  const inMonth = (ts) => (month === 'all' ? true : monthKey(ts) === month)

  const q = normalizeText(search)
  const matchesSearch = (r) => {
    if (!q) return true
    const u = r.user || {}
    const fields = [
      u.nombres, u.apellidos, u.dni, u.cedula, u.email, u.telefono,
      u.nombreEmpresa, u.empresa, u.rif, u.contactoFacturaNombre,
      r.factura?.numero, r.factura?.concepto
    ]
    return fields.some((v) => normalizeText(v).includes(q))
  }

  const filtered = rows.filter(
    (r) =>
      r.factura?.fecha &&
      inWeek(r.factura.fecha) &&
      inMonth(r.factura.fecha) &&
      matchesSearch(r) &&
      (!onlyWithReceipt || Boolean(r.factura?.comprobante))
  )
  const pendientesConComprobante = rows.filter(
    (r) => r.factura?.comprobante && r.factura?.estado !== 'completada'
  ).length
  const total = filtered.reduce((s, r) => s + (Number(r.factura.monto) || 0), 0)

  const rowKey = (r) => `${r.uid}__${r.facturaId}`
  const selectedRows = filtered.filter((r) => selected[rowKey(r)])
  const allSelected = filtered.length > 0 && selectedRows.length === filtered.length

  const toggleAll = () => {
    if (allSelected) setSelected({})
    else setSelected(Object.fromEntries(filtered.map((r) => [rowKey(r), true])))
  }

  const toggleOne = (r) => {
    const key = rowKey(r)
    setSelected((prev) => {
      const next = { ...prev }
      if (next[key]) delete next[key]
      else next[key] = true
      return next
    })
  }

  const bulkDelete = async () => {
    if (!selectedRows.length) return
    if (!window.confirm(`¿Eliminar ${selectedRows.length} factura(s) y su inscripción vinculada? Esta acción no se puede deshacer.`)) return
    setDeleting(true)
    setBulkMsg('')
    try {
      const n = await deleteInscriptionsAndInvoicesBulk(selectedRows)
      setSelected({})
      setBulkMsg(`✅ Se eliminaron ${n} registros (factura e inscripción).`)
    } catch (err) {
      console.error(err)
      alert(`Error al eliminar: ${err?.message || 'intenta de nuevo'}`)
    } finally {
      setDeleting(false)
    }
  }

  const byMonth = useMemo(() => {
    const m = new Map()
    filtered.forEach((r) => {
      if (!r.factura?.fecha) return
      const k = monthKey(r.factura.fecha)
      const prev = m.get(k) || { total: 0, count: 0 }
      prev.total += Number(r.factura.monto) || 0
      prev.count += 1
      m.set(k, prev)
    })
    return [...m.entries()].sort((a, b) => (a[0] > b[0] ? -1 : 1))
  }, [filtered])

  if (error) return <div className="empty empty-error"><p>{t('cat.error')}</p></div>

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <FaSackDollar />
          <h3>{t('admin.paymentsTitle')}</h3>
        </div>

        <div className="filter-bar">
          <label className="field-label admin-payment-search">
            <span><FaMagnifyingGlass /> Buscar por nombre, cédula, apellido, empresa, correo o factura</span>
            <input
              className="input"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ej. Ingry, 12345678, AVGH, FAC-2026..."
              aria-label="Buscar facturas"
            />
          </label>
          <label className="field-label">
            <span>{t('admin.weekFilter')}</span>
            <select className="input" value={week} onChange={(e) => setWeek(e.target.value)}>
              <option value="all">{t('admin.week.all')}</option>
              <option value="current">{t('admin.week.current')}</option>
              <option value="last">{t('admin.week.last')}</option>
            </select>
          </label>
          <label className="field-label">
            <span>{t('admin.monthFilter')}</span>
            <select className="input" value={month} onChange={(e) => setMonth(e.target.value)}>
              <option value="all">{t('admin.month.all')}</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m, lang)}
                </option>
              ))}
            </select>
          </label>
          <button
            className={`btn btn-sm ${onlyWithReceipt ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setOnlyWithReceipt((v) => !v)}
            title="Mostrar solo facturas con comprobante de pago"
          >
            <FaFilePdf /> Con comprobante ({pendientesConComprobante} pendientes)
          </button>
        </div>

        <div className="total-bar">
          <div>
            <span>{t('admin.totalFiltered')}</span>
            <strong>{CURRENCY}{total.toFixed(2)}</strong>
          </div>
          <div>
            <span>{t('admin.count')}</span>
            <strong>{filtered.length}</strong>
          </div>
        </div>

        <div className="monthly-summary">
          <div className="monthly-summary-head">
            <strong><FaFileInvoice /> {t('admin.monthsTotal')}</strong>
            {byMonth.length > 0 && <span>{byMonth.length} {t('admin.count')}</span>}
          </div>
          {byMonth.length === 0 ? (
            <p className="auth-hint">{t('admin.paymentsEmpty')}</p>
          ) : (
            <div className="monthly-summary-items">
              {byMonth.map(([key, v]) => (
                <div className="monthly-chip" key={key}>
                  <span>{monthLabel(key, lang)}</span>
                  <strong>{CURRENCY}{v.total.toFixed(2)}</strong>
                  <small>{v.count} {t('admin.count')}</small>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <FaFileInvoice />
          <h3>{t('admin.paymentsTitle')}</h3>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px', padding: '10px 12px', background: '#f4f6fb', borderRadius: '6px' }}>
          <label className="checkbox" style={{ margin: 0 }}>
            <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={!filtered.length || deleting} />
            <span>Seleccionar todos los filtrados ({filtered.length})</span>
          </label>
          <span style={{ fontSize: '13px', color: '#555' }}>{selectedRows.length} seleccionado(s)</span>
          <button className="btn btn-danger btn-sm" onClick={bulkDelete} disabled={!selectedRows.length || deleting}>
            <FaTrash /> {deleting ? 'Eliminando...' : 'Eliminar seleccionados (factura + inscripción)'}
          </button>
        </div>
        {bulkMsg && (
          <div className="form-success" style={{ marginBottom: '14px', padding: '10px 14px', borderRadius: '6px' }}>{bulkMsg}</div>
        )}
        {loading ? (
          <div className="loading">{t('cat.loading')}</div>
        ) : filtered.length === 0 ? (
          <div className="panel-empty"><p>{t('admin.payments.noFilters')}</p></div>
        ) : (
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: '36px' }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Seleccionar todas" />
                  </th>
                  <th>{t('admin.payments.date')}</th>
                  <th>{t('admin.payments.payer')}</th>
                  <th>{t('admin.payments.course')}</th>
                  <th>{t('admin.amount')}</th>
                  <th>{t('admin.payments.method')}</th>
                  <th>{t('admin.table.status')}</th>
                  <th>{t('admin.payments.receipt')}</th>
                  <th>{t('admin.table.action')}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const concepto =
                    r.factura.concepto && typeof r.factura.concepto === 'object'
                      ? localize(r.factura.concepto, lang)
                      : r.factura.concepto
                  return (
                    <tr key={`${r.uid}-${r.facturaId}`}>
                      <td>
                        <input
                          type="checkbox"
                          checked={Boolean(selected[rowKey(r)])}
                          onChange={() => toggleOne(r)}
                          aria-label={`Seleccionar factura ${r.factura.numero || ''}`}
                        />
                      </td>
                      <td>{formatDate(r.factura.fecha, lang)}</td>
                      <td>
                        <div className="admin-student">
                          <div>
                            <strong>{clientName(r.user)}</strong>
                            <span className="list-sub">{r.user?.email}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="list-main">{concepto || r.factura.numero}</span>
                        <span className="list-sub">{r.factura.numero}</span>
                      </td>
                      <td>
                        <strong>
                          {r.factura.monto > 0
                            ? `${CURRENCY}${r.factura.monto}`
                            : r.factura.tipo === 'afiliacion'
                              ? 'Por cotizar'
                              : t('detail.free')}
                        </strong>
                      </td>
                      <td>{t(paymentLabels[r.factura.metodo] || 'insc.payment.transfer')}</td>
                      <td><FacturaBadge estado={r.factura.estado} /></td>
                      <td>
                        {r.factura.comprobante ? (
                          <div className="payment-receipt-cell">
                            {!isPdfReceipt(r.factura.comprobante) && (
                              <button className="receipt-thumb-link" onClick={() => viewReceipt(r.factura.comprobante)} title="Ver comprobante ampliado">
                                <img src={getReceipt(r.factura.comprobante)?.url} alt="Comprobante" className="receipt-thumb" />
                              </button>
                            )}
                            <div className="btn-row btn-row-sm">
                              <button className="btn btn-outline btn-sm" onClick={() => viewReceipt(r.factura.comprobante)} title="Ver comprobante">
                                <FaFilePdf /> Ver
                              </button>
                              <button className="btn btn-outline btn-sm" onClick={() => downloadReceipt(r.factura.comprobante, r.factura.comprobanteNombre)} title="Descargar comprobante">
                                ↓
                              </button>
                              {r.factura.estado !== 'completada' && (
                                <button className="btn btn-primary btn-sm" onClick={() => markPaid(r)} title="Validar pago y confirmar inscripción">
                                  <FaCheck /> Validar
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="receipt-no">—</span>
                        )}
                      </td>
                      <td>
                        <div className="btn-row btn-row-sm" style={{ flexWrap: 'wrap' }}>
                          <button className="btn btn-outline btn-sm" onClick={() => exportFiscal(r)} title="Descargar datos fiscales PDF">
                            <FaFilePdf /> Fiscal
                          </button>
                          {r.factura.estado !== 'completada' && (
                            <button className="btn btn-outline btn-sm" onClick={() => markPaid(r)} title="Marcar pagado">
                              <FaCheck />
                            </button>
                          )}
                          <button className="btn btn-danger-outline btn-sm" onClick={() => removeInvoice(r.uid, r.facturaId)}>
                            <FaTrash />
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
      </section>
    </>
  )
}