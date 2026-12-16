import { PUBLIC_GUIDES_ENABLED } from '../lib/config'
import { useState } from 'react'
import { Modal, useToast } from './ui'
import { GROUP_LINK, GROUP_QR } from '../lib/group'
import '../styles/join-group.css'

function CopyLinkButton({ className = 'btn btn--primary btn--sm', children = '复制群链接' }) {
  const toast = useToast()
  async function copy() {
    try {
      await navigator.clipboard.writeText(GROUP_LINK)
      toast('群链接已复制')
    } catch {
      toast('复制失败，请手动复制链接')
    }
  }
  return <button type="button" className={className} onClick={copy}>{children}</button>
}

export function JoinGroupCard({ compact = false, note }) {
  return (
    <section className={`card join-group${compact ? ' join-group--compact' : ''}`} aria-labelledby="join-group-title">
      <div className="join-group__body">
        <img className="join-group__qr" src={GROUP_QR} alt="活动黑客松话题群二维码" width="128" height="126" />
        <div className="join-group__copy">
          <h2 id="join-group-title" className="ui-h3">黑客松话题群</h2>
          <p className="muted small">活动话题群：{PUBLIC_GUIDES_ENABLED ? '选手手册、赛程提醒和技术答疑。' : '赛程提醒和技术答疑。'}</p>
          <div className="join-group__actions">
            <CopyLinkButton />
            <a className="btn btn--ghost btn--sm" href={GROUP_LINK} target="_blank" rel="noopener noreferrer">打开群链接 ↗</a>
          </div>
          {note && <p className="muted small">{note}</p>}
        </div>
      </div>
    </section>
  )
}

export function JoinGroupDialog({ open, onClose }) {
  if (!open) return null
  return (
    <Modal title="黑客松话题群" onClose={onClose} className="join-group-dialog">
      <div className="join-group-dialog__body">
        <section className="join-group-channel" aria-labelledby="welcome-community-title">
          <div className="join-group-channel__copy">
            <h4 id="welcome-community-title">加入活动话题群</h4>
            <p>{PUBLIC_GUIDES_ENABLED ? '选手手册、赛程提醒和技术答疑。' : '赛程提醒和技术答疑。'}</p>
          </div>
          <img src={GROUP_QR} alt="活动黑客松话题群二维码" width="180" height="180" />
          <div className="join-group__actions">
            <CopyLinkButton className="btn btn--primary btn--sm" />
            <a className="btn btn--ghost btn--sm" href={GROUP_LINK} target="_blank" rel="noopener noreferrer">打开群链接 ↗</a>
          </div>
        </section>

      </div>
    </Modal>
  )
}

export function JoinGroupInline({ onOpen }) {
  return (
    <div className="status__group">
      <img src={GROUP_QR} alt="活动黑客松话题群二维码" width="72" height="71" />
      <div className="status__group__text">
        <b>黑客松话题群</b>
        <span>活动话题群：{PUBLIC_GUIDES_ENABLED ? '选手手册、赛程提醒和技术答疑。' : '赛程提醒和技术答疑。'}</span>
      </div>
      <div className="status__group__actions">
        <CopyLinkButton className="btn btn--sm" />
        <a className="btn btn--sm" href={GROUP_LINK} target="_blank" rel="noopener noreferrer">打开群链接 ↗</a>
      </div>
    </div>
  )
}
