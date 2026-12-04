export function getMissingProfileFields(profile) {
  if (!profile) return []
  const p = profile
  const isCompany = p.tipoPersona === 'juridico' || (p.afiliado === true && p.tipoAfiliacion === 'corporativo')
  const missing = []

  const has = (v) => String(v ?? '').trim().length > 0
  const hasAny = (...vals) => vals.some(has)

  // Obligatorios/recomendados para todos
  if (!has(p.nombres)) missing.push('Nombre')
  if (!has(p.apellidos)) missing.push('Apellido')
  if (!hasAny(p.dni, p.cedula, p.rif)) missing.push('Cédula/Documento')
  if (!has(p.email)) missing.push('Correo')
  if (!hasAny(p.telefono, p.telefonoCelular)) missing.push('Teléfono')

  // Obligatorios para empresa/jurídico/corporativo
  if (isCompany) {
    if (!hasAny(p.nombreEmpresa, p.empresa)) missing.push('Nombre de empresa')
    if (!has(p.rif)) missing.push('RIF')
    if (!has(p.direccionFiscal)) missing.push('Dirección fiscal')
    if (!has(p.telefonoEmpresa)) missing.push('Teléfono de empresa')
    if (!has(p.contactoFacturaNombre)) missing.push('Contacto de factura (nombre)')
    if (!has(p.contactoFacturaEmail)) missing.push('Contacto de factura (correo)')
  }

  return missing
}

export function isProfileIncomplete(profile) {
  return getMissingProfileFields(profile).length > 0
}
