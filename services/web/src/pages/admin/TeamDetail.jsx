import ProjectReadme from '../../components/ProjectReadme'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { BoothBadge } from '../../components/Booth'
import { Page } from '../../components/Shell'
import { ActionButton, Alert, ConfirmDialog, Empty, Field, LeaveGuard, Loading, Modal, useAction, useToast } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { PUBLIC_PATH } from '../../lib/config'
import * as flow from '../../lib/flow'
import { formatFull, personName } from '../../lib/format'
import { EVIDENCE, LABELS, MAX_TEAM, formFrom } from '../../lib/project'
import { FileList } from '../Project'
import { ProjectBadge, TeamBadge } from './TeamsProjects'

// Project fields in the order captains fill them; long answers take the full width.
const SHORT = ['track', 'technologies', 'source', 'demo', 'video']
const LONG = ['summary', 'description', ...EVIDENCE]

// One team on one page: its project and attachments on the left; status, members, join
// requests and team details on the right. Organisers can act for the captain here.
export default function TeamDetail() {
  const { id } = useParams()
  const { search } = useLocation()
  const back = `/admin/teams${search}`
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    try {
      const [teams, projects] = await Promise.all([flow.teams({ team: id }), flow.projects({ team: id })])
      const project = projects.items[0] || null
      const files = project ? (await flow.projectFiles({ project: project._id, limit: 200 })).items : []
      setData({ team: teams.items[0] || null, project, files }); setError(null)
    } catch (e) { setError(e) }
  }, [id])
  useEffect(() => { setData(null); load() }, [load])

  if (error && !data) {
    if (error.status === 400) return <Page><Empty mark="—" title="找不到这个团队"><Link to={back}>返回团队列表</Link></Empty></Page>
    return <Page><Alert tone="danger" title="无法加载团队" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert></Page>
  }
  if (!data) return <Page><Loading /></Page>
  if (!data.team) return <Page><Empty mark="—" title="找不到这个团队"><Link to={back}>返回团队列表</Link></Empty></Page>
  return <Team {...data} back={back} reload={load} />
}

function Team({ team, project, files, back, reload }) {
  const { busy, error, run } = useAction(reload)
  const [downloadError, setDownloadError] = useState(null)
  const [form, setForm] = useState({ name: team.name, description: team.description })
  const [transferTo, setTransferTo] = useState('')
  const [transferring, setTransferring] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const navigate = useNavigate()
  const toast = useToast()
  const projectId = project?._id || team.projectId || ''
  const galleryPath = projectId ? `${PUBLIC_PATH}/gallery/${projectId}` : ''
  const galleryUrl = galleryPath && typeof window !== 'undefined' ? `${window.location.origin}${galleryPath}` : galleryPath
  async function copyGalleryUrl() {
    try {
      await navigator.clipboard.writeText(galleryUrl)
      toast('已复制展厅链接')
    } catch {
      toast('复制失败，请手动复制展厅链接')
    }
  }
  // A submitted project or any permanent lock freezes the team; until then organisers may
  // remove members or disband it (an unsubmitted, manually locked team included).
  const frozen = team.permanentLocked === true || project?.ddcPublicationStatus === 'published'
  useEffect(() => { setForm({ name: team.name, description: team.description }) }, [team.name, team.description])
  const others = (team.members || []).filter(m => m.user !== team.owner)
  const changed = form.name.trim() !== team.name || form.description.trim() !== team.description
  // The booth draft lives here too, so leaving with either form unsaved asks first.
  const savedBooth = { code: team.booth?.code || '', zone: team.booth?.zone || '' }
  const [booth, setBooth] = useState(savedBooth)
  const boothSource = useRef({ id: team._id, code: savedBooth.code, zone: savedBooth.zone })
  useEffect(() => {
    const next = { id: team._id, code: team.booth?.code || '', zone: team.booth?.zone || '' }
    const prev = boothSource.current
    if (prev.id !== next.id || prev.code !== next.code || prev.zone !== next.zone) {
      boothSource.current = next
      setBooth({ code: next.code, zone: next.zone })
    }
  }, [team._id, team.booth?.code, team.booth?.zone])
  const boothChanged = booth.code.trim() !== savedBooth.code || booth.zone.trim() !== savedBooth.zone
  const saveInfo = () => run('edit', () => flow.editTeam(team._id, form.name.trim(), form.description.trim()), '团队信息已保存')
  const saveBooth = () => run('booth', () => flow.setBooth(team._id, booth.code.trim().toUpperCase(), booth.zone.trim()), '展位已更新')
  const saveAll = async () => (!boothChanged || await saveBooth()) && (!changed || await saveInfo())
  // A permanently locked team refuses every membership mutation, including from here:
  // no unlock, no transfer, no accept — the API has no admin bypass either.
  const permanentLocked = team.permanentLocked === true
  // Actions that do not apply stay visible, greyed, with the reason for screen readers.
  const LOCKED = '作品提交后团队已永久锁定', FROZEN = '团队已提交作品，成员不能再变动'

  return (
    <Page wide>
      <div className="review" role="region" aria-label={team.name}>
        <div className="stack-sm">
          <Link className="ui-eyebrow back-link" to={back} aria-label="返回团队列表"><span aria-hidden="true">‹</span>团队与作品</Link>
          <div className="row wrap"><h1 className="ui-h2">{team.name}</h1><BoothBadge booth={team.booth} /></div>
        </div>
        {error && <Alert tone="danger" title="操作没有完成">{errorMessage(error)}</Alert>}
        {downloadError && <Alert tone="danger" title="下载失败">{errorMessage(downloadError)}</Alert>}
        {permanentLocked && <Alert tone="info" title="团队已永久锁定" />}

        <div className="review-layout">
          <div className="stack">
            <section className="card stack-sm" aria-labelledby="project-title">
              <div className="review-status"><h2 id="project-title" className="card__title">作品{project?.name ? ` · ${project.name}` : ''}</h2><div className="row"><ProjectBadge project={project} /></div></div>
              {project
                ? <ProjectMeta project={project} />
                : <p className="muted small">队长还没有创建作品。</p>}
              {project && <CoverPreview file={files.find(f => String(f._id) === String(project.coverFileId))} />}
              {project?.ddcPublicationStatus === 'published' && <div className="stack-sm">
                {project.ddcGalleryApproved && project.ddcGalleryHasUnapprovedChanges && <Alert tone="info" title="选手已更新作品内容">当前公开页仍展示上次审核通过的版本（版本 {project.ddcGalleryApprovedRevision}）；核对下方最新内容无误后可同步更新公开页。</Alert>}
                <div className="row wrap">
                  {(!project.ddcGalleryApproved || project.ddcGalleryHasUnapprovedChanges) && <button type="button" className="btn btn--primary btn--sm" disabled={!!busy} onClick={() => run('approveGallery', () => flow.approveProjectGallery(project._id, true, project.ddcRevision), project.ddcGalleryApproved ? '已更新公开发布内容' : '作品已确认并公开发布')}>{project.ddcGalleryApproved ? '确认发布最新修改' : '确认公开发布'}</button>}
                  {project.ddcGalleryApproved && <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy} onClick={() => setConfirm({ title: '撤回公开发布？', label: '撤回公开', danger: true, body: '撤回后作品将立即从展厅和扫码页面隐藏，不影响评审。', fn: () => flow.approveProjectGallery(project._id, false), done: '已撤回公开发布' })}>撤回公开发布</button>}
                </div>
              </div>}
              {galleryUrl && <div className="stack-sm">
                <div className="row wrap"><strong>固定展厅链接</strong>
                  <button type="button" className="btn btn--quiet btn--sm" onClick={copyGalleryUrl}>复制链接</button>
                </div>
                {project?.ddcPublicationStatus === 'published' && project.ddcGalleryApproved
                  ? <a className="mono break" href={galleryPath} target="_blank" rel="noopener noreferrer">{galleryUrl}</a>
                  : <><span className="mono break">{galleryUrl}</span><p className="muted small">{project?.ddcPublicationStatus === 'published' ? '作品已提交，点击「确认公开发布」后对外可见' : '建队时已固定，作品提交并确认公开后可访问'}</p></>}
              </div>}
              {project?.ddcExcluded && <Alert tone="warn" title="已移出评审">{project.ddcExclusionReason}</Alert>}
              {project && <ProjectFields form={formFrom(project)} />}
            </section>
            {project && <ProjectReadme projectId={project._id} source={project.source} />}
            {project && <FileList files={files} onDownload={f => flow.downloadFile(f._id, f.name).catch(setDownloadError)} />}
          </div>

          <aside className="stack">
            <BoothEditor booth={booth} prelimGroups={team.prelimGroups} onChange={setBooth} changed={boothChanged} busy={busy} onSave={saveBooth} />

            <section className="card stack-sm" aria-labelledby="team-title">
              <div className="review-status"><h2 id="team-title" className="card__title">团队</h2><div className="row"><TeamBadge team={team} /></div></div>
              {team.recruitment && <p className="muted small">招募方向：{team.recruitment}</p>}
              <ActionButton hideReason className="btn btn--ghost btn--sm" disabled={!!busy} reason={permanentLocked ? LOCKED : ''}
                onClick={() => setConfirm(team.complete
                  ? { title: '解锁团队？', label: '解锁', fn: () => flow.lockTeam(team._id, false), done: '团队已解锁' }
                  : { title: '锁定团队？', label: '锁定', fn: () => flow.lockTeam(team._id, true), done: '团队已锁定' })}>
                {team.complete || permanentLocked ? '解锁团队' : '锁定团队'}
              </ActionButton>
              <ActionButton hideReason className="btn btn--danger btn--sm" disabled={!!busy} reason={frozen ? '团队已提交作品，不能解散' : ''}
                onClick={() => setConfirm({ title: `解散 ${team.name}？`, label: '解散团队', danger: true, fn: () => flow.disbandTeam(team._id), done: '团队已解散', after: () => navigate(back, { replace: true }) })}>
                解散团队
              </ActionButton>
            </section>

            <section className="card stack-sm" aria-labelledby="members-title">
              <h2 id="members-title" className="card__title">成员 <span className="muted small">{team.count} / {MAX_TEAM}</span></h2>
              <ul className="member-list">
                {(team.members || []).map(m => <li key={m.user}><span className="avatar" aria-hidden="true">{personName(m.name).slice(0, 1)}</span><span className="member-list__who"><span>{personName(m.name)}{m.role && <> <span className="muted small">{m.role}</span></>}</span>{m.phone && <span className="muted small mono">{m.phone}</span>}</span>{m.user === team.owner ? <span className="badge badge--accepted">队长</span> : <span className="member-list__action"><ActionButton hideReason className="btn btn--quiet btn--sm" disabled={!!busy} reason={frozen ? FROZEN : ''}
                  onClick={() => setConfirm({ title: `把 ${personName(m.name)} 移出团队？`, label: '移出', danger: true, fn: () => flow.removeMember(team._id, m.user), done: '成员已移出' })}>移出</ActionButton></span>}</li>)}
              </ul>
              {others.length > 0 && <ActionButton className="btn btn--ghost btn--sm" disabled={!!busy} reason={permanentLocked ? LOCKED : team.complete ? '团队已锁定，先解锁再移交' : ''} onClick={() => { setTransferTo(''); setTransferring(true) }}>移交队长</ActionButton>}
              {transferring && <Modal title="移交队长" busy={!!busy} onClose={() => setTransferring(false)} actions={<button type="button" className="btn btn--primary" disabled={!transferTo || !!busy || team.complete || permanentLocked} onClick={() => { setTransferring(false); setConfirm({ title: `把队长移交给 ${personName(others.find(m => m.user === transferTo)?.name)}？`, label: '移交', fn: () => flow.transferCaptain(team._id, transferTo), done: '已移交队长' }) }}>下一步</button>}>
                <Field label="新队长"><select className="select" aria-label="移交给" value={transferTo} onChange={e => setTransferTo(e.target.value)}><option value="">选择一位队员</option>{others.map(m => <option key={m.user} value={m.user}>{personName(m.name)}</option>)}</select></Field>
              </Modal>}
            </section>

            <section className="card stack-sm" aria-labelledby="candidates-title">
              <h2 id="candidates-title" className="card__title">入队申请</h2>
              {!(team.candidates || []).length ? <p className="muted small">没有待处理的申请</p> : (
                <div className="notes">
                  {team.candidates.map(c => (
                    <div key={c.user} className="note-item">
                      <header className="row wrap"><b>{personName(c.name)}</b>{c.org && <span className="muted small">{c.org}</span>}{(c.skills || []).map(s => <span key={s} className="skill-tag">{s}</span>)}</header>
                      {c.message}
                      <div className="row row--end">
                        <ActionButton hideReason className="btn btn--danger btn--sm" disabled={!!busy} reason={permanentLocked ? LOCKED : ''} onClick={() => run('reject', () => flow.rejectMember(team._id, c.user), '已拒绝申请')}>拒绝</ActionButton>
                        <ActionButton hideReason className="btn btn--primary btn--sm" disabled={!!busy} reason={permanentLocked ? LOCKED : team.complete ? '团队已锁定，先解锁再接受' : team.count >= MAX_TEAM ? '队伍已满' : ''} onClick={() => run('accept', () => flow.acceptMember(team._id, c.user), `${personName(c.name)} 已加入团队`)}>接受</ActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <form className="card stack-sm" aria-labelledby="info-title" onSubmit={e => { e.preventDefault(); saveInfo() }}>
              <h2 id="info-title" className="card__title">团队信息</h2>
              <Field label="队名" required count={form.name.length} max={50}>
                <input className="input" value={form.name} maxLength={50} disabled={team.complete} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
              </Field>
              <Field label="团队简介" count={form.description.length} max={1000}>
                <textarea className="textarea" value={form.description} maxLength={1000} disabled={team.complete} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
              </Field>
              <div className="row row--end"><ActionButton hideReason type="submit" className="btn btn--ghost btn--sm" disabled={!changed || !form.name.trim() || !!busy} reason={team.complete ? '团队已锁定，先解锁再修改' : ''}>保存团队信息</ActionButton></div>
              <p className="muted small review-id">团队编号 <span className="mono">{team._id}</span><br />作品编号 <span className="mono">{projectId}</span></p>
            </form>
          </aside>
        </div>
      </div>

      <LeaveGuard dirty={boothChanged || (changed && !team.complete)} onSave={saveAll} saveDisabled={changed && !form.name.trim()} title="团队修改尚未保存">
      </LeaveGuard>
      <ConfirmDialog open={!!confirm} title={confirm?.title} confirmLabel={confirm?.label} tone={confirm?.danger ? 'danger' : 'primary'} busy={!!busy}
        onConfirm={async () => { const ok = await run('confirm', confirm.fn, confirm.done); const after = confirm.after; setConfirm(null); if (ok) after?.() }} onCancel={() => setConfirm(null)}>
        {confirm?.body}
      </ConfirmDialog>
    </Page>
  )
}

// Booth codes and zones are event logistics set by organisers; they stay editable
// after the team locks. An empty code clears the booth entirely.
function BoothEditor({ booth, prelimGroups, onChange, changed, busy, onSave }) {
  const { code, zone } = booth
  return (
    <section className="card stack-sm" aria-labelledby="booth-title">
      <h2 id="booth-title" className="card__title">展位</h2>
      {prelimGroups?.length === 2 && <p className="muted small">初审错峰巡展：上半场 {prelimGroups[0]} 组 · 下半场 {prelimGroups[1]} 组</p>}
      <div className="two">
        <Field label="分区" count={zone.length} max={30}>
          <input className="input" value={zone} maxLength={30} placeholder="如 A区" aria-label="展位分区" onChange={e => onChange(b => ({ ...b, zone: e.target.value }))} />
        </Field>
        <Field label="展位编号" count={code.length} max={30}>
          <input className="input mono" value={code} maxLength={30} placeholder="如 26" aria-label="展位编号" onChange={e => onChange(b => ({ ...b, code: e.target.value }))} />
        </Field>
      </div>
      <div className="row row--end">
        <button type="button" className="btn btn--ghost btn--sm" disabled={!!busy || !changed} onClick={onSave}>保存展位</button>
      </div>
    </section>
  )
}

function ProjectFields({ form }) {
  const value = k => {
    if (k === 'technologies') return form.technologies.join('、')
    if (['source', 'demo', 'video'].includes(k) && /^https?:\/\//i.test(form[k])) return <a href={form[k]} target="_blank" rel="noreferrer noopener" className="break">{form[k]}</a>
    return form[k]
  }
  return (
    <dl className="detail review-detail divided">
      {SHORT.map(k => <div key={k}><dt>{LABELS[k]}</dt><dd>{value(k)}</dd></div>)}
      {LONG.map(k => <div key={k} className="review-detail__wide"><dt>{LABELS[k]}</dt><dd>{value(k)}</dd></div>)}
    </dl>
  )
}

// Revision and the latest timestamp, leaving out whatever the project does not have.
function ProjectMeta({ project }) {
  const parts = [project.ddcRevision ? `版本 ${project.ddcRevision}` : '', project.updatedAt ? `更新于 ${formatFull(project.updatedAt)}` : project.createdAt ? `创建于 ${formatFull(project.createdAt)}` : ''].filter(Boolean)
  return parts.length ? <p className="muted small">{parts.join(' · ')}</p> : null
}

function CoverPreview({ file }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let active = true, url
    setSrc('')
    if (file) Promise.resolve(flow.fileBlob(file._id, file.name)).then(blob => { if (active) { url = URL.createObjectURL(blob); setSrc(url) } }).catch(() => {})
    return () => { active = false; if (url) URL.revokeObjectURL(url) }
  }, [file?._id, file?.name])
  return src ? <img src={src} alt="作品封面预览" style={{ maxHeight: 220, maxWidth: '100%', objectFit: 'contain', borderRadius: 8, border: '1px solid #ddd' }} /> : null
}
