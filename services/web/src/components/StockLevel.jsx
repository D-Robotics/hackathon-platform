import '../styles/material-design.css'

// The display is based solely on currently available pieces, with no implied stock total.
export default function StockLevel({ model }) {
  const available = Math.max(0, Number(model.available) || 0)
  const segments = Math.min(available, 10)
  return <div className={'stock-meter' + (available === 0 ? ' stock-meter--empty' : '')}>
    <div className="stock-meter__label"><strong>{available}<small> 件</small></strong><span>当前可借</span></div>
    <div className="stock-meter__segments" role="img" aria-label={model.name + '：' + (available ? available + ' 件可借' : '暂无可借设备')}>
      {Array.from({ length: segments }, (_, i) => <span className="stock-meter__unit" key={i} />)}
      {available === 0 && <span className="stock-meter__none" aria-hidden="true" />}
    </div>
  </div>
}
