import '../styles/rejection-mode.css'

export const rejectionLabel = mode => mode === 'return' ? '退回' : mode === 'final' ? '直接不通过' : '不通过'
export const rejectionDone = mode => mode === 'return' ? '已退回，选手可修改资料后重新提交' : '已标记为不通过，选手不能再次提交'

export default function RejectionMode({ value, onChange, disabled }) {
  return <fieldset className="rejection-mode" disabled={disabled}>
    <legend>处理方式</legend>
    {[['return', '退回，允许再次提交', '选手可以修改资料后重新提交审核。'], ['final', '直接不通过，不允许再次提交', '选手只能查看原报名，管理员可在后台重新审核。']].map(([mode, title, description]) => <label key={mode} className={`rejection-mode__option${value === mode ? ' is-selected' : ''}`}>
      <input type="radio" name="rejection-mode" value={mode} checked={value === mode} onChange={() => onChange(mode)} />
      <span><strong>{title}</strong><small>{description}</small></span>
    </label>)}
  </fieldset>
}
