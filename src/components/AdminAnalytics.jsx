import { useMemo } from 'react'
import { FaChartColumn, FaUsers, FaCircleCheck, FaSackDollar, FaChair } from 'react-icons/fa6'
import { useLang } from '../i18n'
import { localize } from '../utils/localized'
import { CURRENCY } from '../config'

const FREE_TYPES = ['exonerado', 'invitado', 'junta', 'facilitador']
const PAGADAS = ['completada', 'aprobada']
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

const METHOD_LABELS = {
  cash: 'Efectivo',
  transfer: 'Transferencia',
  mobile: 'Pago móvil',
  card: 'Tarjeta',
  binance: 'Binance Pay',
  gratis: 'Gratis'
}

const ts = (v) => {
  if (!v) return 0
  return typeof v === 'number' ? v : new Date(v).getTime() || 0
}

function Bars({ items, color = '#2563eb', empty = 'Sin datos en el período' }) {
  const max = Math.max(1, ...items.map((i) => i.value))
  if (!items.length) return <p className="auth-hint">{empty}</p>
  return (
    <div className="dash-bars">
      {items.map((item) => (
        <div className="dash-bar-row" key={item.label}>
          <span className="dash-bar-label" title={item.label}>{item.label}</span>
          <div className="dash-bar-track">
            <div className="dash-bar-fill" style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: item.color || color }} />
          </div>
          <strong className="dash-bar-value">{item.value}</strong>
        </div>
      ))}
    </div>
  )
}

function DonutLegend({ parts }) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  let acc = 0
  const gradient = total
    ? parts.map((p) => {
        const from = (acc / total) * 100
        acc += p.value
        return `${p.color} ${from}% ${(acc / total) * 100}%`
      }).join(', ')
    : '#e5e7eb'
  return (
    <div className="dash-donut-layout">
      <div className="dash-donut" style={{ background: `conic-gradient(${gradient})` }}>
        <div className="dash-donut-hole">
          <strong>{total}</strong>
          <small>Total</small>
        </div>
      </div>
      <ul className="dash-legend">
        {parts.map((p) => (
          <li key={p.label}>
            <span className="dash-dot" style={{ background: p.color }} />
            <span>{p.label}</span>
            <strong>{p.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function AdminAnalytics({
  inscripciones,
  facturas,
  users,
  actividades,
  selectedActId,
  periodMonths,
  onSelectAct
}) {
  const { lang } = useLang()

  const data = useMemo(() => {
    const periodStart = periodMonths > 0 ? Date.now() - periodMonths * 30 * 24 * 60 * 60 * 1000 : 0
    const inPeriod = (v) => !periodStart || ts(v) >= periodStart
    const matchAct = (id) => !selectedActId || id === selectedActId

    const filtered = inscripciones.filter(
      (i) => matchAct(i.actividadId) && inPeriod(i.fecha || i.validadaFecha || i.fechaAsistencia)
    )

    const facturaMap = new Map()
    facturas.forEach((f) => facturaMap.set(`${f.uid}|${f.actividadId}`, f))

    const estadoPago = (i) => {
      const f = facturaMap.get(`${i.uid}|${i.actividadId}`)
      return f?.factura?.estado || (Number(i.monto) === 0 ? 'completada' : 'pendiente')
    }

    const categoria = (i) => {
      const est = estadoPago(i)
      if (est === 'rechazada' || i.estado === 'rechazada') return 'rechazada'
      if (FREE_TYPES.includes(i.tipoAsistente) || Number(i.monto) === 0) return 'gratis'
      if (PAGADAS.includes(est)) return 'pagada'
      return 'pendiente'
    }

    const cats = { pagada: 0, pendiente: 0, rechazada: 0, gratis: 0 }
    filtered.forEach((i) => { cats[categoria(i)] += 1 })

    const presentes = filtered.filter((i) => i.presente === true).length
    const confirmadas = filtered.filter((i) => i.estado === 'confirmada' || i.estado === 'confirmed').length
    const pagadas = cats.pagada + cats.gratis

    const facturasFiltradas = facturas.filter(
      (f) => matchAct(f.actividadId) && inPeriod(f.factura?.fecha) && PAGADAS.includes(f.factura?.estado)
    )
    const ingresos = facturasFiltradas.reduce((s, f) => s + (Number(f.factura?.monto) || 0), 0)

    // Tendencia mensual
    const meses = []
    const countMeses = periodMonths > 0 ? periodMonths : 12
    for (let k = countMeses - 1; k >= 0; k--) {
      const d = new Date(new Date().getFullYear(), new Date().getMonth() - k, 1)
      meses.push({
        label: MESES[d.getMonth()] + (periodMonths === 0 ? ` ${String(d.getFullYear()).slice(2)}` : ''),
        value: 0
      })
    }
    const indexByMonth = {}
    meses.forEach((m, idx) => { indexByMonth[m.label] = idx })
    filtered.forEach((i) => {
      const d = new Date(ts(i.fecha || i.validadaFecha || i.fechaAsistencia))
      const key = MESES[d.getMonth()] + (periodMonths === 0 ? ` ${String(d.getFullYear()).slice(2)}` : '')
      const idx = indexByMonth[key]
      if (idx !== undefined) meses[idx].value += 1
    })

    // Top actividades
    const byAct = {}
    filtered.forEach((i) => { byAct[i.actividadId] = (byAct[i.actividadId] || 0) + 1 })
    const topActividades = Object.entries(byAct)
      .map(([id, value]) => ({
        label: localize(actividades.find((a) => a.id === id)?.titulo, lang) || id,
        value,
        id
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5)

    // Métodos de pago (facturas cobradas)
    const byMetodo = {}
    facturasFiltradas.forEach((f) => {
      const m = f.factura?.metodo || 'transfer'
      byMetodo[m] = (byMetodo[m] || 0) + 1
    })
    const metodos = Object.entries(byMetodo)
      .map(([k, value]) => ({ label: METHOD_LABELS[k] || k, value }))
      .sort((a, b) => b.value - a.value)

    // Afiliados por plan
    const afiliados = users.filter((u) => u.afiliado === true && u.rol !== 'admin' && inPeriod(u.afiliadoDesde || u.fechaRegistro))
    const planes = { individual: 0, corporativo: 0 }
    afiliados.forEach((u) => {
      const plan = u.tipoAfiliacion || u.planAfiliacion || 'individual'
      planes[plan === 'corporativo' ? 'corporativo' : 'individual'] += 1
    })

    // Resumen por actividad
    const resumen = actividades.map((a) => {
      const rows = filtered.filter((i) => i.actividadId === a.id)
      const cupo = Number(a.cupo) || 0
      return {
        id: a.id,
        titulo: localize(a.titulo, lang) || a.id,
        inscritos: rows.length,
        pagados: rows.filter((i) => ['pagada', 'gratis'].includes(categoria(i))).length,
        presentes: rows.filter((i) => i.presente === true).length,
        aforo: cupo > 0 ? Math.min(100, Math.round((rows.length / cupo) * 100)) : null
      }
    }).filter((r) => !selectedActId || r.id === selectedActId)

    const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0)

    return {
      total: filtered.length,
      pagadas,
      presentes,
      confirmadas,
      espera: filtered.filter((i) => i.listaEspera === true).length,
      ingresos,
      tasaPago: pct(pagadas, filtered.length),
      tasaAsistencia: pct(presentes, confirmadas),
      cats,
      meses,
      topActividades,
      metodos,
      planes,
      resumen
    }
  }, [inscripciones, facturas, users, actividades, selectedActId, periodMonths, lang])

  const scopeName = selectedActId
    ? (localize(actividades.find((a) => a.id === selectedActId)?.titulo, lang) || 'Evento seleccionado')
    : 'Todas las actividades'

  return (
    <section className="panel dash-analytics">
      <div className="panel-head">
        <FaChartColumn />
        <h3>Análisis de datos</h3>
      </div>

      <div className="dash-kpis">
        <div className="dash-kpi">
          <span>Inscripciones</span>
          <strong>{data.total}</strong>
          <small>en el período seleccionado</small>
        </div>
        <div className="dash-kpi is-green">
          <FaCircleCheck className="dash-kpi-icon" />
          <span>Pagadas</span>
          <strong>{data.pagadas}</strong>
          <small>{data.tasaPago}% del total</small>
        </div>
        <div className="dash-kpi is-gold">
          <FaSackDollar className="dash-kpi-icon" />
          <span>Ingresos cobrados</span>
          <strong>{CURRENCY}{data.ingresos.toLocaleString('es-VE')}</strong>
          <small>facturas aprobadas</small>
        </div>
        <div className="dash-kpi is-blue">
          <FaChair className="dash-kpi-icon" />
          <span>Asistencia</span>
          <strong>{data.presentes}</strong>
          <small>{data.tasaAsistencia}% de confirmadas</small>
        </div>
      </div>

      <div className="dash-charts-grid">
        <div className="dash-chart-card">
          <h4>Tendencia de inscripciones</h4>
          <p className="dash-chart-scope">{scopeName}</p>
          <Bars items={data.meses} color="#2563eb" />
        </div>
        <div className="dash-chart-card">
          <h4>Estado de los pagos</h4>
          <p className="dash-chart-scope">{scopeName}</p>
          <DonutLegend parts={[
            { label: 'Pagadas', value: data.cats.pagada, color: '#16a34a' },
            { label: 'Gratis / exonerados', value: data.cats.gratis, color: '#6b7280' },
            { label: 'Pendientes', value: data.cats.pendiente, color: '#f59e0b' },
            { label: 'Rechazadas', value: data.cats.rechazada, color: '#dc2626' }
          ]} />
        </div>
        <div className="dash-chart-card">
          <h4>Métodos de pago</h4>
          <p className="dash-chart-scope">{scopeName}</p>
          <Bars items={data.metodos} color="#7c3aed" />
        </div>
        <div className="dash-chart-card">
          <h4>Afiliados por plan</h4>
          <p className="dash-chart-scope">General (no depende del evento)</p>
          <DonutLegend parts={[
            { label: 'Individual', value: data.planes.individual, color: '#2563eb' },
            { label: 'Corporativo', value: data.planes.corporativo, color: '#f59e0b' }
          ]} />
        </div>
        <div className="dash-chart-card dash-chart-wide">
          <h4>{selectedActId ? 'Detalle del evento seleccionado' : 'Inscripciones por actividad (top 5)'}</h4>
          <p className="dash-chart-scope">{scopeName}</p>
          {selectedActId ? (
            <Bars items={[
              { label: 'Inscritos', value: data.total, color: '#0d9488' },
              { label: 'Pagados', value: data.pagadas, color: '#16a34a' },
              { label: 'Presentes', value: data.presentes, color: '#2563eb' },
              { label: 'Lista de espera', value: data.espera, color: '#f59e0b' }
            ]} />
          ) : (
            <Bars items={data.topActividades} color="#0d9488" />
          )}
        </div>
      </div>

      <h4 className="dash-table-title"><FaUsers /> Resumen por actividad</h4>
      <div className="table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Actividad</th>
              <th>Inscritos</th>
              <th>Pagados</th>
              <th>Presentes</th>
              <th>Aforo</th>
            </tr>
          </thead>
          <tbody>
            {data.resumen.length === 0 ? (
              <tr><td colSpan={5}><p className="auth-hint">No hay actividades registradas.</p></td></tr>
            ) : data.resumen.map((r) => (
              <tr
                key={r.id}
                className="dash-row-click"
                title="Ver sillas de esta actividad"
                onClick={() => onSelectAct(r.id)}
              >
                <td><strong>{r.titulo}</strong></td>
                <td>{r.inscritos}</td>
                <td>{r.pagados}</td>
                <td>{r.presentes}</td>
                <td>{r.aforo === null ? '—' : `${r.aforo}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="auth-hint">Haz clic en una actividad para ver sus sillas en el panel de aforo.</p>
    </section>
  )
}
