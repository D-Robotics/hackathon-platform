export default function QuantityStepper({ label, value, max, disabled, onChange }) {
  const number = Number(value)
  return <div className="quantity-stepper" role="group" aria-label={`${label} 调整`}>
    <button type="button" aria-label={`${label} 减少`} disabled={disabled || number <= 1} onClick={() => onChange(Math.max(1, (number || 1) - 1))}>−</button>
    <input type="number" inputMode="numeric" aria-label={label} min={1} max={max} step={1} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} />
    <button type="button" aria-label={`${label} 增加`} disabled={disabled || number >= max} onClick={() => onChange(Math.min(max, (number || 0) + 1))}>+</button>
  </div>
}
