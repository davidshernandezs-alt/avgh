import { useEffect, useState } from 'react'
import { FaXmark, FaDownload } from 'react-icons/fa6'

export default function ReceiptViewer() {
  const [receipt, setReceipt] = useState(null)

  useEffect(() => {
    const onOpen = (e) => setReceipt(e.detail)
    window.addEventListener('avgh:view-receipt', onOpen)
    return () => window.removeEventListener('avgh:view-receipt', onOpen)
  }, [])

  useEffect(() => {
    if (!receipt) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setReceipt(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [receipt])

  if (!receipt) return null

  return (
    <div className="receipt-viewer-backdrop" onClick={() => setReceipt(null)}>
      <div className="receipt-viewer" onClick={(e) => e.stopPropagation()}>
        <div className="receipt-viewer-head">
          <strong>{receipt.name || 'Archivo adjunto'}</strong>
          <div className="btn-row btn-row-sm">
            <a className="btn btn-outline btn-sm" href={receipt.url} download={receipt.name} onClick={(e) => e.stopPropagation()}>
              <FaDownload /> Descargar
            </a>
            <button className="btn-icon" onClick={() => setReceipt(null)} aria-label="Cerrar">
              <FaXmark />
            </button>
          </div>
        </div>
        <div className="receipt-viewer-body">
          {receipt.isPdf ? (
            <iframe src={receipt.url} title="Archivo PDF" />
          ) : receipt.isImage ? (
            <img src={receipt.url} alt="Archivo adjunto" />
          ) : (
            <div style={{ padding: '28px', textAlign: 'center', color: 'var(--muted)' }}>
              <p>Este archivo no tiene vista previa en el navegador.</p>
              <p>Usa el botón <strong>Descargar</strong> para abrirlo en tu equipo.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
