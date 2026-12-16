import { useState } from 'react'
import Markdown from 'react-markdown'
import { Modal } from './ui'
import documents from '../registration-terms.json'

// One affirmative for the personal information policy; its title opens the policy alone
// in the shared reader. The note under the checkbox tells applicants that final works
// stay public after the event and that the showcase materials and their authorization
// are confirmed at project submission. Reading never checks the box; only the checkbox does.
export default function ConsentField({ field, checked, onChange, error }) {
  const [open, setOpen] = useState(false)
  const privacy = documents.terms.privacyConsent
  return <div className="consent-block">
    <label className={`check ${error ? 'check--invalid' : ''}`}>
      <input type="checkbox" data-field={field.key} checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>{field.options[0]}<button type="button" className="consent-terms-link" aria-haspopup="dialog" onClick={e => { e.preventDefault(); setOpen(true) }}>《{privacy.shortTitle}》</button>。</span>
    </label>
    <p className="muted small">最终参赛作品将公开展示，具体展示内容与授权范围将在提交作品时确认。</p>
    {error && <span className="field__error">{error}</span>}
    {open && <PolicyDialog title={privacy.title} markdown={privacy.markdown} onClose={() => setOpen(false)} />}
  </div>
}

// A single document, verbatim markdown in the shared wide reading dialog.
export function PolicyDialog({ title, markdown, onClose }) {
  return <Modal title={title} onClose={onClose} className="consent-terms-dialog">
    <article className="consent-terms">
      <dl className="consent-terms__contact"><div><dt>组织方名称</dt><dd>{documents.controllerName || '________________'}</dd></div><div><dt>联系邮箱或渠道</dt><dd>{documents.contact || '________________'}</dd></div></dl>
      <div className="consent-terms__markdown"><Markdown>{markdown}</Markdown></div>
    </article>
  </Modal>
}
