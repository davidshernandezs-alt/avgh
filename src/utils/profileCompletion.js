function has(value) {
  return String(value ?? '').trim().length > 0
}

function hasAny(...values) {
  return values.some(has)
}

function isCompanyProfile(p) {
  return p?.tipoPersona === 'juridico' || (p?.afiliado === true && p?.tipoAfiliacion === 'corporativo')
}

function getRequiredFields(profile) {
  const p = profile || {}
  const fields = [
    { label: 'Nombre', ok: has(p.nombres) },
    { label: 'Apellido', ok: has(p.apellidos) },
    { label: 'Cédula/Documento', ok: hasAny(p.dni, p.cedula, p.rif) },
    { label: 'Correo', ok: has(p.email) },
    { label: 'Teléfono', ok: hasAny(p.telefono, p.telefonoCelular) }
  ]

  if (isCompanyProfile(p)) {
    fields.push(
      { label: 'Nombre de empresa', ok: hasAny(p.nombreEmpresa, p.empresa) },
      { label: 'RIF', ok: has(p.rif) },
      { label: 'Dirección fiscal', ok: has(p.direccionFiscal) },
      { label: 'Teléfono de empresa', ok: has(p.telefonoEmpresa) },
      { label: 'Contacto de factura (nombre)', ok: has(p.contactoFacturaNombre) },
      { label: 'Contacto de factura (correo)', ok: has(p.contactoFacturaEmail) }
    )
  }

  return fields
}

export function getMissingProfileFields(profile) {
  return getRequiredFields(profile).filter((f) => !f.ok).map((f) => f.label)
}

export function getProfileCompletion(profile) {
  const fields = getRequiredFields(profile)
  const missing = fields.filter((f) => !f.ok).map((f) => f.label)
  const total = fields.length
  const completed = total - missing.length
  const percent = total ? Math.round((completed / total) * 100) : 100
  const criticalLabels = ['Cédula/Documento', 'RIF', 'Correo']
  const criticalMissing = missing.filter((label) => criticalLabels.includes(label))
  const missingMajority = total > 0 && completed < total / 2

  let status = 'complete'
  if (missing.length > 0) status = criticalMissing.length > 0 || missingMajority ? 'critical' : 'partial'

  return { percent, total, completed, missing, criticalMissing, status }
}

export function isProfileIncomplete(profile) {
  return getMissingProfileFields(profile).length > 0
}
