import { Outlet } from 'react-router'
import { useEventAvailability } from '../lib/use-event-availability'
import { SITE_HOME } from '../lib/config'
import { Page } from './Shell'
import { Alert, Empty, Loading } from './ui'

export default function GalleryGate() {
  const { loading, galleryOpen, error, reload } = useEventAvailability()
  if (loading) return <Page><Loading /></Page>
  if (error) return <Page><Alert tone="danger" title="展厅状态加载失败" action={<button type="button" className="btn btn--ghost btn--sm" onClick={reload}>重试</button>} /></Page>
  if (!galleryOpen) return <Page><Empty title="展厅暂未开放"><span style={{ display: 'block', marginBottom: 16 }}>作品展厅开放后可浏览全部参赛作品。</span><a className="btn btn--ghost" href={SITE_HOME}>返回活动首页</a></Empty></Page>
  return <Outlet />
}
