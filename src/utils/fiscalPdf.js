import { jsPDF } from 'jspdf'

function val(v) {
  const s = String(v ?? '').trim()
  return s || '—'
}

function line(doc, label, value, x, y, maxWidth = 170) {
  doc.setFont('helvetica', 'bold')
  doc.text(`${label}:`, x, y)
  doc.setFont('helvetica', 'normal')
  const text = val(value)
  const lines = doc.splitTextToSize(text, maxWidth - 45)
  doc.text(lines, x + 45, y)
  return y + Math.max(6, lines.length * 6)
}

export function downloadFiscalDataPDF({ person, factura, inscripcion, actividad, employees = [], employeeInscriptions = [] }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageW = 210
  let y = 16

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.text('AVGH - Datos Fiscales / Facturación', pageW / 2, y, { align: 'center' })
  y += 8
  doc.setFontSize(10)
  doc.setFont('helvetica', 'normal')
  doc.text(`Generado: ${new Date().toLocaleString('es-VE')}`, pageW / 2, y, { align: 'center' })
  y += 10

  doc.setDrawColor(0, 26, 84)
  doc.line(14, y, pageW - 14, y)
  y += 8

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.text('Datos del inscrito / contribuyente', 14, y)
  y += 7
  doc.setFontSize(10)

  const nombre = person?.tipoPersona === 'juridico'
    ? (person?.nombreEmpresa || person?.empresa || `${person?.nombres || ''} ${person?.apellidos || ''}`.trim())
    : `${person?.nombres || ''} ${person?.apellidos || ''}`.trim()
  y = line(doc, 'Nombre/Razón social', nombre, 14, y)
  y = line(doc, 'Tipo persona', person?.tipoPersona === 'juridico' ? 'Jurídico / Empresa' : 'Natural', 14, y)
  y = line(doc, 'Cédula/DNI', person?.dni || person?.cedula, 14, y)
  y = line(doc, 'RIF', person?.rif, 14, y)
  y = line(doc, 'Correo', person?.email, 14, y)
  y = line(doc, 'Teléfono', person?.telefono || person?.telefonoCelular, 14, y)
  y = line(doc, 'Teléfono empresa', person?.telefonoEmpresa, 14, y)
  y = line(doc, 'Empresa', person?.nombreEmpresa || person?.empresa, 14, y)
  y = line(doc, 'Cargo', person?.cargo, 14, y)
  y = line(doc, 'Dirección fiscal', person?.direccionFiscal, 14, y)
  y = line(doc, 'Dirección oficina', person?.direccionOficina, 14, y)
  y = line(doc, 'Contacto factura', person?.contactoFacturaNombre, 14, y)
  y = line(doc, 'Correo factura', person?.contactoFacturaEmail, 14, y)
  y = line(doc, 'Responsable', person?.responsableNombre, 14, y)
  y = line(doc, 'Tel. responsable', person?.responsableTelefono, 14, y)

  if (factura || inscripcion || actividad) {
    y += 4
    doc.line(14, y, pageW - 14, y)
    y += 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Datos de inscripción / factura', 14, y)
    y += 7
    doc.setFontSize(10)
    if (actividad) y = line(doc, 'Evento/Actividad', actividad, 14, y)
    if (factura?.numero) y = line(doc, 'N° factura', factura.numero, 14, y)
    if (factura?.concepto) y = line(doc, 'Concepto', factura.concepto, 14, y)
    if (factura?.monto !== undefined) y = line(doc, 'Monto', `${factura.monto} ${factura.moneda || 'USD'}`, 14, y)
    if (factura?.estado) y = line(doc, 'Estado factura', factura.estado, 14, y)
    if (factura?.metodo) y = line(doc, 'Método', factura.metodo, 14, y)
    if (inscripcion?.estado) y = line(doc, 'Estado inscripción', inscripcion.estado, 14, y)
  }

  if (employees.length > 0) {
    y += 4
    if (y > 250) { doc.addPage(); y = 16 }
    doc.line(14, y, pageW - 14, y)
    y += 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text('Empleados inscritos / vinculados', 14, y)
    y += 7
    doc.setFontSize(9)
    employees.forEach((emp, idx) => {
      if (y > 270) { doc.addPage(); y = 16 }
      const name = `${emp.nombres || ''} ${emp.apellidos || ''}`.trim() || emp.email || emp.dni || 'Empleado'
      const insc = employeeInscriptions.filter((r) => String(r.user?.dni || r.user?.cedula || '').replace(/\D/g, '') === String(emp.dni || '').replace(/\D/g, ''))
      const acts = insc.map((r) => r.actividadNombre || r.actividadId).filter(Boolean).join(', ')
      const row = `${idx + 1}. ${name} | CI: ${val(emp.dni || emp.cedula)} | ${val(emp.email)} | ${acts ? `Eventos: ${acts}` : 'Sin inscripciones registradas'}`
      const lines = doc.splitTextToSize(row, pageW - 28)
      doc.setFont('helvetica', 'normal')
      doc.text(lines, 14, y)
      y += lines.length * 5 + 2
    })
  }

  const safeName = (nombre || 'datos-fiscales').replace(/[^\w\s-]/g, '').trim().slice(0, 40) || 'datos-fiscales'
  doc.save(`Datos_fiscales_${safeName}.pdf`)
}
