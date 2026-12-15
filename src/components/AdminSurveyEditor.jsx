import { useEffect, useState } from 'react'
import { ref, get, set } from 'firebase/database'
import { FaPlus, FaTrash, FaCheck } from 'react-icons/fa6'
import { useLang } from '../i18n'
import { useActivities } from '../data/useData'
import { localize } from '../utils/localized'
import { db, DB_ROOT } from '../firebase'
import { SURVEY_QUESTIONS, SURVEY_OPEN_QUESTIONS } from '../data/survey'

const clone = (arr) => arr.map((x) => ({ ...x, options: x.options ? [...x.options] : undefined }))

export default function AdminSurveyEditor() {
  const { t, lang } = useLang()
  const { items: actividades } = useActivities()
  const [actividadId, setActividadId] = useState('')
  const [questions, setQuestions] = useState(() => clone(SURVEY_QUESTIONS))
  const [openQuestions, setOpenQuestions] = useState(() => clone(SURVEY_OPEN_QUESTIONS))
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!actividadId) return
    let active = true
    get(ref(db, `${DB_ROOT}/config/encuestas/${actividadId}`))
      .then((snap) => {
        if (!active) return
        const val = snap.val()
        setQuestions(val?.questions ? clone(val.questions) : clone(SURVEY_QUESTIONS))
        setOpenQuestions(val?.openQuestions ? clone(val.openQuestions) : clone(SURVEY_OPEN_QUESTIONS))
        setMsg('')
      })
      .catch(() => {})
    return () => { active = false }
  }, [actividadId])

  const changeQuestion = (i, field, value) => {
    setQuestions((prev) => prev.map((q, idx) => (idx === i ? { ...q, [field]: value } : q)))
    setMsg('')
  }
  const changeOption = (i, oi, value) => {
    setQuestions((prev) => prev.map((q, idx) => {
      if (idx !== i) return q
      const options = [...(q.options || [])]
      options[oi] = value
      return { ...q, options }
    }))
    setMsg('')
  }
  const addQuestion = () => {
    setQuestions((prev) => [...prev, {
      id: `personalizada_${Date.now()}`,
      section: '',
      text: '',
      options: ['Opción 1', 'Opción 2', 'Opción 3', 'Opción 4']
    }])
  }
  const removeQuestion = (i) => setQuestions((prev) => prev.filter((_, idx) => idx !== i))

  const changeOpen = (i, value) => {
    setOpenQuestions((prev) => prev.map((q, idx) => (idx === i ? { ...q, text: value } : q)))
    setMsg('')
  }
  const addOpen = () => setOpenQuestions((prev) => [...prev, { id: `abierta_${Date.now()}`, text: '' }])
  const removeOpen = (i) => setOpenQuestions((prev) => prev.filter((_, idx) => idx !== i))

  const save = async () => {
    if (!actividadId) {
      setMsg('Selecciona un evento.')
      return
    }
    const bad = questions.find((q) => !q?.id || !String(q?.text || '').trim() || !Array.isArray(q?.options) || q.options.length < 2)
    if (bad) {
      setMsg('Revisa las preguntas: cada una debe tener texto y al menos 2 opciones.')
      return
    }
    setBusy(true)
    setMsg('')
    try {
      const config = JSON.parse(JSON.stringify({
        questions,
        openQuestions,
        actualizadoEn: Date.now()
      }))
      await set(ref(db, `${DB_ROOT}/config/encuestas/${actividadId}`), config)
      setMsg('✅ Encuesta guardada para este evento.')
    } catch (err) {
      const code = String(err?.code || err?.message || '')
      const detail = code.includes('permission') || code.includes('denied')
        ? ' Firebase no permitió guardar. Revisa que estés logueado como admin y las reglas.'
        : ''
      setMsg(`❌ No se pudo guardar la encuesta.${detail}`)
      console.error(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <FaPlus />
        <h3>Encuesta por evento</h3>
      </div>
      <p className="auth-hint">
        Edita las preguntas y opciones de la encuesta de satisfacción de cada curso, diplomado, congreso o evento.
      </p>

      <label className="field-label">
        <span>Evento</span>
        <select className="input" value={actividadId} onChange={(e) => setActividadId(e.target.value)}>
          <option value="">— Selecciona un evento —</option>
          {actividades.map((a) => (
            <option key={a.id} value={a.id}>{localize(a.titulo, lang)}</option>
          ))}
        </select>
      </label>

      <div className="survey-editor-list">
        <h4>Preguntas cerradas (escala 1 a 4)</h4>
        {questions.map((q, i) => (
          <div className="survey-editor-card" key={q.id}>
            <div className="field-row">
              <label className="field-label">
                <span>Sección</span>
                <input className="input" value={q.section || ''} onChange={(e) => changeQuestion(i, 'section', e.target.value)} />
              </label>
              <button type="button" className="btn-icon btn-icon-danger" onClick={() => removeQuestion(i)} aria-label="Quitar pregunta">
                <FaTrash />
              </button>
            </div>
            <label className="field-label">
              <span>Pregunta {i + 1}</span>
              <textarea className="input textarea" rows={2} value={q.text || ''} onChange={(e) => changeQuestion(i, 'text', e.target.value)} />
            </label>
            <div className="field-row survey-editor-options">
              {(q.options || []).map((opt, oi) => (
                <label className="field-label" key={oi}>
                  <span>Opción {oi + 1}</span>
                  <input className="input" value={opt} onChange={(e) => changeOption(i, oi, e.target.value)} />
                </label>
              ))}
            </div>
          </div>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={addQuestion}>
          <FaPlus /> Agregar pregunta
        </button>

        <h4>Preguntas abiertas</h4>
        {openQuestions.map((q, i) => (
          <div className="survey-editor-card" key={q.id}>
            <div className="field-row">
              <label className="field-label">
                <span>Pregunta abierta {i + 1}</span>
                <textarea className="input textarea" rows={2} value={q.text || ''} onChange={(e) => changeOpen(i, e.target.value)} />
              </label>
              <button type="button" className="btn-icon btn-icon-danger" onClick={() => removeOpen(i)} aria-label="Quitar pregunta abierta">
                <FaTrash />
              </button>
            </div>
          </div>
        ))}
        <button type="button" className="btn btn-outline btn-sm" onClick={addOpen}>
          <FaPlus /> Agregar pregunta abierta
        </button>
      </div>

      <div className="btn-row" style={{ marginTop: '14px' }}>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
          <FaCheck /> {busy ? 'Guardando...' : 'Guardar encuesta del evento'}
        </button>
      </div>
      {msg && <p className="auth-hint">{msg}</p>}
    </section>
  )
}
