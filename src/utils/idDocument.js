// Tipos de documento aceptados por la AVGH.
export const DOCUMENT_TYPES = [
  ['V', 'Venezolano (V-)'],
  ['E', 'Extranjero (E-)'],
  ['J', 'Jurídico (J-)'],
  ['P', 'Pasaporte (P-)'],
  ['G', 'Gubernamental (G-)'],
  ['C', 'Comunal (C-)'],
  ['M', 'Militar / Diplomado (M-)'],
  ['R', 'Representante / Sucesión (R-)']
]

const PREFIXES = DOCUMENT_TYPES.map(([code]) => code)

export function docDigits(value) {
  return String(value || '').replace(/\D/g, '')
}

// Normaliza V12345678 -> V-12345678 y conserva el dígito verificador del RIF.
export function normalizeDocument(value, type = 'V') {
  const raw = String(value || '').trim().toUpperCase().replace(/\s+/g, '')
  if (!raw) return ''
  const first = raw[0]
  if (PREFIXES.includes(first)) return raw.includes('-') ? raw : `${first}-${raw.slice(1)}`
  const code = PREFIXES.includes(type) ? type : 'V'
  return `${code}-${docDigits(raw)}`
}

// Compara documentos por su valor numérico: acepta V-1234, 1234, J-0034 y 34.
export function documentMatches(value, candidate) {
  const normalize = (v) => docDigits(v).replace(/^0+/, '')
  const a = normalize(value)
  const b = normalize(candidate)
  return a.length > 0 && a === b
}

// Claves iniciales posibles para un documento: con prefijo, con ceros y sin ceros.
export function documentPasswordCandidates(value) {
  const out = []
  const add = (v) => {
    const text = String(v || '')
    if (text && !out.includes(text)) out.push(text)
  }
  const raw = String(value || '').trim()
  const digitsValue = docDigits(raw)
  add(raw)
  if (digitsValue) {
    add(digitsValue)
    add(String(Number(digitsValue)))
  }
  if (raw && /^[A-Za-z]/.test(raw)) add(normalizeDocument(raw))
  return out
}
