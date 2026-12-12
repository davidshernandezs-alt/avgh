import { getProfileCompletion } from '../utils/profileCompletion'

const COLORS = {
  complete: '#16a34a',
  partial: '#f59e0b',
  critical: '#dc2626'
}

const LABELS = {
  complete: 'Datos completos',
  partial: 'Datos incompletos',
  critical: 'Datos críticos pendientes'
}

export default function ProfileCompletionRing({ profile, children }) {
  const { percent, status, missing, criticalMissing } = getProfileCompletion(profile)
  const color = COLORS[status]
  const detail = missing.length
    ? `${LABELS[status]} · ${percent}% completado. Falta: ${missing.join(', ')}.`
    : `${LABELS[status]} · 100% completado.`

  return (
    <div
      className={`profile-completion-ring ring-${status}`}
      style={{ '--ring-pct': `${percent}%`, '--ring-color': color }}
      title={detail}
      aria-label={detail}
    >
      <div className="profile-completion-ring-inner">{children}</div>
      <span className="profile-completion-ring-label">{percent}%</span>
      {criticalMissing.length > 0 && <span className="profile-completion-ring-dot" aria-hidden="true" />}
    </div>
  )
}
