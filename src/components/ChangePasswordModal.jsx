import { useState } from 'react'
import { FaLock, FaXmark } from 'react-icons/fa6'
import { useAuth } from '../auth/AuthContext'

export default function ChangePasswordModal({ onClose }) {
  const { changePassword } = useAuth()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setMsg('')
    if (form.next !== form.confirm) {
      setMsg('Las contraseñas nuevas no coinciden.')
      return
    }
    if (form.next.length < 6) {
      setMsg('La contraseña debe tener al menos 6 caracteres.')
      return
    }
    setBusy(true)
    try {
      await changePassword(form.current, form.next)
      setMsg('Contraseña actualizada correctamente.')
      setForm({ current: '', next: '', confirm: '' })
    } catch (err) {
      setMsg(
        err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential'
          ? 'La contraseña actual es incorrecta.'
          : 'No se pudo cambiar la contraseña. Intenta de nuevo.'
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="qr-modal-backdrop" onClick={onClose}>
      <div className="qr-modal change-password-modal" onClick={(e) => e.stopPropagation()}>
        <div className="admin-detail-head no-print">
          <h3><FaLock /> Cambiar contraseña</h3>
          <button className="btn-icon" onClick={onClose} aria-label="Cerrar">
            <FaXmark />
          </button>
        </div>
        <p className="auth-hint">
          Si te registraron en un curso o empresa, tu clave inicial es tu cédula (sin puntos ni guiones).
        </p>
        <form className="form form-pad" onSubmit={submit}>
          <label className="field-label">
            <span>Contraseña actual</span>
            <input
              type="password"
              className="input"
              value={form.current}
              onChange={(e) => setForm({ ...form, current: e.target.value })}
              required
            />
          </label>
          <label className="field-label">
            <span>Nueva contraseña</span>
            <input
              type="password"
              className="input"
              value={form.next}
              onChange={(e) => setForm({ ...form, next: e.target.value })}
              required
            />
          </label>
          <label className="field-label">
            <span>Confirmar nueva contraseña</span>
            <input
              type="password"
              className="input"
              value={form.confirm}
              onChange={(e) => setForm({ ...form, confirm: e.target.value })}
              required
            />
          </label>
          {msg && <p className={msg.includes('correctamente') ? 'form-success' : 'form-error'}>{msg}</p>}
          <div className="btn-row" style={{ marginTop: '12px' }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? '...' : <><FaLock /> Cambiar contraseña</>}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              <FaXmark /> Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
