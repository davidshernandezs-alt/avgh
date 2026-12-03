// Utilidades para ver y descargar comprobantes guardados como data URL en RTDB.
// Los navegadores bloquean navegar a URIs data: con target="_blank" (pestaña en
// blanco). Convertimos a blob: (sí navega) y ofrecemos descarga real.

export function getReceipt(dataUrl) {
  if (!dataUrl) return null
  if (typeof dataUrl === 'string') return { url: dataUrl, name: '', type: '' }
  if (typeof dataUrl === 'object' && dataUrl.dataUrl) {
    return { url: dataUrl.dataUrl, name: dataUrl.name || '', type: dataUrl.type || '' }
  }
  return null
}

export function extFromMime(mime) {
  if (!mime) return 'jpg'
  if (mime.includes('pdf')) return 'pdf'
  if (mime.includes('png')) return 'png'
  return 'jpg'
}

export function isPdfUrl(dataUrl) {
  return String(dataUrl || '').startsWith('data:application/pdf')
}

// Detecta PDFs tanto en data URL como en objetos { dataUrl, type, name }.
export function isPdfReceipt(receipt) {
  const r = getReceipt(receipt)
  if (!r) return false
  return isPdfUrl(r.url) || String(r.type || '').includes('pdf') || /\.pdf$/i.test(r.name || '')
}

export function fileNameFor(receipt, fallback = 'comprobante') {
  const base = (receipt?.name || fallback).replace(/\.[^.]+$/, '')
  return `${base}.${extFromMime(receipt?.type || (isPdfUrl(receipt?.url) ? 'application/pdf' : ''))}`
}

export async function toObjectUrl(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob()
  return URL.createObjectURL(blob)
}

export async function viewReceipt(receipt) {
  const r = getReceipt(receipt)
  if (!r) return
  const url = await toObjectUrl(r.url)
  // Se muestra dentro de la app (los navegadores bloquean abrir data: en otra pestaña).
  const isPdf = isPdfReceipt(receipt)
  const isImage = !isPdf && (
    String(r.url).startsWith('data:image/') || String(r.type || '').startsWith('image/')
  )
  window.dispatchEvent(new CustomEvent('avgh:view-receipt', {
    detail: { url, name: fileNameFor(r), isPdf, isImage }
  }))
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000)
}

export async function downloadReceipt(receipt, fallback) {
  const r = getReceipt(receipt)
  if (!r) return
  // Convertimos a blob: para que la descarga funcione también con data:.
  let url = r.url
  let temporary = false
  try {
    if (String(r.url).startsWith('data:')) {
      url = await toObjectUrl(r.url)
      temporary = true
    }
    const a = document.createElement('a')
    a.href = url
    a.download = fileNameFor(r, fallback)
    document.body.appendChild(a)
    a.click()
    a.remove()
  } finally {
    if (temporary) setTimeout(() => URL.revokeObjectURL(url), 60 * 1000)
  }
}
