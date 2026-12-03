import { FaEye, FaDownload } from 'react-icons/fa6'
import { getReceipt, viewReceipt, downloadReceipt } from '../utils/receiptFile'

// Ver y descargar cualquier archivo adjunto guardado como data URL en Firebase.
// Evita abrir data: en otra pestaña (el navegador lo bloquea) usando el visor interno.
export default function AttachmentButtons({ value, label = 'Ver', fallbackName = 'archivo', showName = false }) {
  const receipt = getReceipt(value)
  if (!receipt) return null
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
      {showName && <small>{receipt.name || fallbackName}</small>}
      <button type="button" className="btn btn-outline btn-sm" onClick={() => viewReceipt(value)}>
        <FaEye /> {label}
      </button>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => downloadReceipt(value, fallbackName)}>
        <FaDownload /> Descargar
      </button>
    </span>
  )
}
