import { DOCUMENT_TYPES } from '../utils/idDocument'

// Campo de documento con selector de tipo (V, E, J, P, G, C, M, R).
// Se usa en login, activación de clave y registro.
export default function IdDocumentInput({
  value,
  onChange,
  type,
  onTypeChange,
  placeholder,
  required = false,
  autoComplete
}) {
  return (
    <div className="id-document-input">
      <select
        className="input id-doc-type"
        value={type}
        onChange={(e) => onTypeChange(e.target.value)}
        aria-label="Tipo de documento"
        title="Tipo de documento"
      >
        {DOCUMENT_TYPES.map(([code, label]) => (
          <option key={code} value={code} title={label}>{code}-</option>
        ))}
      </select>
      <input
        className="input"
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required={required}
      />
    </div>
  )
}
