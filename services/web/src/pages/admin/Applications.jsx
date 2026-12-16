import ApplicationReviewTabs from '../../components/ApplicationReviewTabs'
import { useReviewDraft } from '../../lib/use-review-draft'
import RejectionMode, { rejectionLabel, rejectionDone } from '../../components/RejectionMode'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, Badge, ConfirmDialog, Empty, Loading, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import { formatDateTime } from '../../lib/format'
import { AdmissionReminder, DECISIONS } from './ApplicationDetail'
import { Pager, SearchBox, useApplications, useFilterParams, useReviewCounts } from './useApplications'

import { AGREEMENT_TABS, MY_REVIEW_TABS, REVIEW_TABS, VERDICT_TABS, reviewFilters, reviewTab } from './reviewFilters'
import { useSession } from '../../session'
import { REVIEW_OPINIONS } from '../../lib/application'

const BATCH = ['accepted', 'waitlist', 'rejected']

export default function Applications() {
  const { access } = useSession()
  const [params, update] = useFilterParams()
  const filters = reviewFilters(params)
  const active = reviewTab(params)
  const { data, error, loading, reload } = useApplications(filters)
  const counts = useReviewCounts(filters.q, data, filters.referral, filters.stage, filters.suggestion, filters.myReview)
  const navigate = useNavigate()
  const { search } = useLocation()
  const listRef = useRef(null)
  const changePage = page => {
    update({ page: String(page) })
    listRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }

  const rows = data?.applications || []
  // The detail page keeps the list filters in its query string for the way back.
  const detailPath = a => `/admin/applications/${a.id}${search}`
  // Pending rows on this page can be ticked and decided together; a new page or filter starts empty.
  const [picked, setPicked] = useState({})
  const [mobileSelection, setMobileSelection] = useState(false)
  const cancelSelection = () => { setPicked({}); setMobileSelection(false) }
  const [deciding, setDeciding] = useState(null)
  useEffect(() => { setPicked({}); setMobileSelection(false) }, [filters.status, filters.stage, filters.q, filters.page, filters.referral, filters.suggestion, filters.consensus, filters.sort, filters.myReview])
  const pendingRows = rows.filter(a => a.status === 'pending')
  const chosen = pendingRows.filter(a => picked[a.id])
  const allPicked = pendingRows.length > 0 && pendingRows.every(a => picked[a.id])
  const pickAll = on => setPicked(on ? Object.fromEntries(pendingRows.map(a => [a.id, true])) : {})
  return (
    <Page wide>
      <div className="page-head">
        <div><h1 className="ui-h2">报名审核</h1></div>
      </div>
      <ApplicationReviewTabs />
      {filters.referral && <div className="toolbar"><span>正在查看合作伙伴链接的报名</span><button className="btn btn--ghost btn--sm" onClick={() => update({ referral: '' })}>查看全部报名</button><button className="btn btn--ghost btn--sm" onClick={() => ddc.exportApplications(filters).catch(() => alert('导出失败，请重试'))}>导出当前结果</button>{access?.admin && <Link className="text-link" to="/admin/referrals">返回链接管理</Link>}</div>}
      <div className="application-list" ref={listRef} data-mobile-selection={mobileSelection}><div className="card card--flush">
        <div className="toolbar review-toolbar">
          <div className="tabs review-tabs" role="tablist" aria-label="报名状态">
            {REVIEW_TABS.map(({ key, label, status, stage }) => (
              <button key={key} type="button" role="tab" aria-selected={active.key === key} onClick={() => update({ status, stage })}>{label}{counts?.tabs[key] !== undefined && <em>{counts.tabs[key]}</em>}</button>
            ))}
          </div>
          <select className="select review-mobile-filter" aria-label="报名状态" value={active.key} onChange={e => {
            const selected = REVIEW_TABS.find(t => t.key === e.target.value)
            if (selected) update({ status: selected.status, stage: selected.stage })
          }}>
            {REVIEW_TABS.map(({ key, label }) => <option key={key} value={key}>{label}{counts?.tabs[key] !== undefined ? ' ' + counts.tabs[key] : ''}</option>)}
          </select>
          <div className="review-search-sort">
            <SearchBox value={filters.q} onChange={q => update({ q })} placeholder="搜索姓名、学校/单位、专业、城市、技能或手机号" />
            {filters.status === 'pending' && <div className="review-sort-label"><span>排序</span><div className="review-sort-buttons" role="group" aria-label="排序方式">
              <button type="button" aria-pressed={!filters.sort} onClick={() => update({sort:''})}>提交时间</button>
              <button type="button" disabled={filters.suggestion==='none'} aria-pressed={filters.sort==='votes'} onClick={() => update({sort:'votes'})}>{filters.suggestion && filters.suggestion!=='none' ? '该建议人数优先' : '审核人数优先'}</button>
            </div></div>}
          </div>
          <div className="opinion-filter">
            <div className="opinion-filter__row" role="group" aria-label="我的审核"><span className="opinion-filter__label">我的审核</span><div className="opinion-filter__options">
              {MY_REVIEW_TABS.map(({key,label}) => <button key={key} type="button" aria-pressed={(filters.myReview || '') === key} onClick={() => update({myReview:key})}>{label}</button>)}
            </div></div>
            {filters.status === 'pending' && <>
              <div className="opinion-filter__row" role="group" aria-label="按建议类型筛选"><span className="opinion-filter__label">审核建议</span><div className="opinion-filter__options">
                {VERDICT_TABS.map(({key,label}) => <button key={key} type="button" aria-pressed={(filters.suggestion || '') === key} onClick={() => update({suggestion:key,consensus:'',...(key==='none'?{sort:''}:{})})}><span>{label}</span>{key && counts?.suggestion?.[key] !== undefined && <em>{counts.suggestion[key]}</em>}</button>)}
              </div></div>
              <div className="opinion-filter__row" role="group" aria-label="按建议情况筛选"><span className="opinion-filter__label">建议情况</span><div className="opinion-filter__options">
                {AGREEMENT_TABS.map(({key,label}) => <button key={key} type="button" disabled={filters.suggestion==='none' && !!key} aria-pressed={(filters.consensus || '') === key} onClick={() => update({consensus:key})}><span>{label}</span>{key && counts?.consensus?.[key] !== undefined && <em>{counts.consensus[key]}</em>}</button>)}
              </div></div>
            </>}
          </div>

        </div>
        {error && <div className="card-pad"><Alert tone="danger" title="无法加载报名列表" action={<button className="btn btn--ghost btn--sm" onClick={reload}>重试</button>}>{errorMessage(error)}</Alert></div>}
        {!data && loading && <Loading />}
        {data && !rows.length && <Empty mark="0" title="没有符合条件的报名" />}
        {access?.admin && pendingRows.length > 0 && <div className="review-mobile-selection">
          <span>{mobileSelection ? `已选 ${chosen.length} 份` : `本页 ${rows.length} 份`}</span>
          <button type="button" className="btn btn--quiet btn--sm" aria-pressed={mobileSelection} onClick={() => mobileSelection ? cancelSelection() : setMobileSelection(true)}>{mobileSelection ? '退出批量选择' : '批量选择'}</button>
        </div>}
        {access?.admin && chosen.length > 0 && <div className="toolbar batch-bar" role="region" aria-label="批量审核">
          <b>已选 {chosen.length} 份</b>
          <span className="toolbar__spacer" />
          {BATCH.filter(k => k !== 'accepted' || access?.admin).map(k => <button key={k} type="button" className={`btn btn--sm ${k === 'accepted' ? 'btn--primary' : k === 'rejected' ? 'btn--danger' : 'btn--ghost'}`} disabled={k === 'accepted' && chosen.some(a => a.guardianAdmission?.blocked)} title={k === 'accepted' ? chosen.find(a => a.guardianAdmission?.blocked)?.guardianAdmission.reason : undefined} onClick={() => setDeciding(k)}>{DECISIONS[k].label}</button>)}
          <button type="button" className="btn btn--quiet btn--sm" onClick={cancelSelection}>取消选择</button>
        </div>}
        {rows.length > 0 && (
          <div className="table-wrap" aria-busy={loading}>
            <table className="table table--stack table--fixed table--applications">
              <colgroup>{access?.admin && <col style={{ width: 52 }} />}<col style={{ width: '17%' }} /><col style={{ width: '21%' }} /><col style={{ width: '10%' }} /><col style={{ width: '11%' }} /><col style={{ width: '14%' }} /><col style={{ width: '27%' }} /></colgroup>
              <thead><tr>{access?.admin && <th><label className="review-select-all"><input type="checkbox" aria-label="全选本页待审核的报名" checked={allPicked} disabled={!pendingRows.length} onChange={e => pickAll(e.target.checked)} /><span>全选本页待审核</span></label></th>}<th>申请人</th><th>联系方式</th><th>技能方向</th><th>{filters.status === 'incomplete' ? '最近保存' : '提交时间'}</th><th>状态</th><th>审核建议</th></tr></thead>
              <tbody>
                {rows.map(a => (
                  // The whole row opens the detail page; the name link keeps it reachable by keyboard and new tabs.
                  <tr key={a.id} className="row-open" data-picked={!!picked[a.id]} onClick={e => { if (!e.target.closest('a, input, button, label')) navigate(detailPath(a)) }}>
                    {access?.admin && <td className="review-select-cell"><label className="review-select"><input type="checkbox" aria-label={`选择 ${a.details?.name || ''}`} disabled={a.status !== 'pending'} checked={!!picked[a.id]} onChange={e => setPicked(p => ({ ...p, [a.id]: e.target.checked }))} /></label></td>}
                    <td className="person" data-label="申请人"><Link className="row-open__link" to={detailPath(a)} aria-label={`查看 ${a.details?.name || ''}`}><b>{a.details?.name}</b></Link>{a.details?.org && <span className="review-person-org">{a.details.org}</span>}{a.attribution?.partner?.name && <span className="review-person-org">合作伙伴：{a.attribution.partner.name}</span>}{a.attribution?.conference && <span className="review-person-org">大会 H5</span>}</td>
                    <td className="person" data-label="联系方式"><b className="num">{a.details?.phone}</b><span>{a.details?.email}</span></td>
                    <td className="wrap clip" data-label="技能方向">{(a.details?.skills || []).join('、')}</td>
                    <td className="num review-submitted" data-label={filters.status === 'incomplete' ? '最近保存' : '提交时间'}>{formatDateTime(a.status === 'incomplete' ? a.updatedAt || a.createdAt : a.details?.sentAt || a.createdAt)}</td>
                    <td className="review-application-status" data-label="状态"><Badge rejectionMode={a.rejectionMode} roleTransfer={a.roleTransfer} status={a.status} stage={a.stage} />{a.status === 'pending' && a.guardianAdmission?.blocked && <span className="review-person-org">{a.guardianAdmission.status === 'ageMissing' ? '年龄段待补充' : '监护人待确认'}</span>}</td>
                    <td className="review-opinions" data-label="审核建议"><ReviewerOpinions items={a.recommendations} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager direct pagination={data?.pagination} loading={loading} onPage={changePage} />
      </div>
      </div>
      {access?.admin && deciding && <BatchDecision decision={deciding} rows={chosen} onCancel={() => setDeciding(null)} onDone={() => { setDeciding(null); cancelSelection(); reload() }} onConflict={reload} />}
    </Page>
  )
}

function ReviewerOpinions({ items = [] }) {
  const groups = Object.entries(REVIEW_OPINIONS).map(([decision, label]) => ({
    decision, label, names: items.filter(item => (item.decision || 'accepted') === decision).map(item => item.name?.trim() || item.user),
  })).filter(group => group.names.length)
  // The vote count is the third layer: it marks how much evidence a row carries.
  const votes = items.length
  const mark = <span className={`opinion-votes${votes ? '' : ' opinion-votes--empty'}`}>{votes ? `${votes} 票` : '未评'}</span>
  if (!groups.length) return mark
  return <div className="review-opinions-cell">
    {mark}
    <ul className="application-opinions" aria-label="审核建议">
      {groups.map(group => <li key={group.decision} className={`application-opinions__group application-opinions__group--${group.decision}`}>
        <span className="application-opinions__label">{group.label}</span><span className="application-opinions__names">{group.names.join('、')}</span>
      </li>)}
    </ul>
  </div>
}


// The same decision, reason and notice for every chosen application; reject and waitlist need both texts.
function BatchDecision({ decision, rows, onCancel, onDone, onConflict }) {
  const toast = useToast()
  const def = DECISIONS[decision]
  const { templateLoading, templateError, reason, setReason, publicMessage, setPublicMessage, rejectionMode, setRejectionMode } = useReviewDraft(decision, '{姓名}')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const required = ['rejected', 'waitlist'].includes(decision)
  const reasonRequired = decision === 'waitlist'
  async function confirm() {
    setBusy(true); setError(null)
    try {
      await ddc.reviewBatch(rows.map(a => ({ id: a.id, version: a.version })), decision, { reason: reason.trim(), publicMessage: publicMessage.trim(), ...(decision === 'rejected' ? { rejectionMode } : {}), ...(publicMessage.includes('{姓名}') ? { personalizeNames: true } : {}) })
      toast(`${rows.length} 份报名：${decision === 'rejected' ? rejectionDone(rejectionMode) : def.done}`); onDone()
    } catch (e) { setError(e); if (['VERSION_CONFLICT', 'STATE_CONFLICT','GUARDIAN_CONFIRMATION_REQUIRED','AGE_GROUP_REQUIRED'].includes(e.code)) onConflict() } finally { setBusy(false) }
  }
  return (
    <ConfirmDialog open title={`${def.label} ${rows.length} 份报名？`} confirmLabel={`${decision === 'rejected' ? rejectionLabel(rejectionMode) : def.label}（${rows.length} 份）`} tone={def.tone || 'primary'} busy={busy}
      confirmDisabled={(['accepted','rejected','waitlist'].includes(decision) && (templateLoading || !!templateError)) || (decision === 'accepted' && (templateLoading || !!templateError || rows.some(a => a.guardianAdmission?.blocked))) || (decision === 'rejected' && !rejectionMode) || (reasonRequired && !reason.trim()) || (required && !publicMessage.trim())} onConfirm={confirm} onCancel={onCancel}>
      <p className="muted small">{rows.map(a => a.details?.name).join('、')}</p>
      {decision === 'accepted' && <AdmissionReminder />}
      {['accepted','rejected','waitlist'].includes(decision) && templateLoading && <p>正在读取通知模板…</p>}
      {['accepted','rejected','waitlist'].includes(decision) && templateError && <Alert tone="danger">通知模板加载失败，请关闭后重试。</Alert>}
      {decision === 'rejected' && <RejectionMode value={rejectionMode} onChange={setRejectionMode} disabled={busy} />}
      {error && <Alert tone="danger">{['VERSION_CONFLICT', 'STATE_CONFLICT'].includes(error.code) ? `${errorMessage(error)}。列表已刷新。` : errorMessage(error)}</Alert>}
      {decision !== 'rejected' && <label className="field">内部理由{reasonRequired ? '（必填）' : '（选填）'}
        <textarea className="textarea" aria-label="内部理由" value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} disabled={busy} />
      </label>}
      <label className="field">给选手的通知说明{required ? '（必填）' : '（选填）'}
        <textarea className="textarea" aria-label="给选手的通知说明" rows={6} required={required} value={publicMessage} onChange={e => setPublicMessage(e.target.value)} maxLength={1000} disabled={busy} />
        {publicMessage.includes('{姓名}') && <span className="field__hint">发送时自动替换为每位选手的姓名。</span>}
      </label>
    </ConfirmDialog>
  )
}
