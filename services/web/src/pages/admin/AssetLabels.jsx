import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { Page } from '../../components/Shell'
import { Alert, Empty, Loading } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { allPages } from '../../lib/csv'
import AssetLabelPreview from '../../components/AssetLabelPreview'
import { buildPrinterFile } from '../../lib/asset-label-print'
import * as material from '../../lib/material'
import '../../styles/asset-labels.css'

export default function AssetLabels() {
  const [params] = useSearchParams(), modelId = params.get('model') || ''
  const location = useLocation(), addedIds = Array.isArray(location.state?.addedAssetIds) ? location.state.addedAssetIds : []
  const [data, setData] = useState(null), [error, setError] = useState(null), [chosen, setChosen] = useState({}), [busy, setBusy] = useState(false)
  useEffect(() => { if (!modelId) return; let live = true; setData(null); setChosen(Object.fromEntries(addedIds.map(id => [id, true]))); Promise.all([allPages((page, limit) => material.list('assets', { modelId, state: 'inUse', page, limit })), allPages((page, limit) => material.list('models', { page, limit }))]).then(([assets, models]) => { if (live) setData({ assets, model: models.find(m => m.id === modelId) }) }, e => { if (live) setError(e) }); return () => { live = false } }, [modelId, location.key])
  const back = <Link className="ui-eyebrow back-link" to="/admin/materials?tab=assets"><span aria-hidden="true">‹</span>库存</Link>
  if (!modelId) return <Page><Empty mark="—" title="请先选择型号">{back}</Empty></Page>
  if (error && !data) return <Page><Alert tone="danger" title="无法加载设备">{errorMessage(error)}</Alert></Page>
  if (!data) return <Page><Loading /></Page>
  const name = data.model?.name || '设备', visibleAssets = addedIds.length ? data.assets.filter(a => addedIds.includes(a.id)) : data.assets, selected = visibleAssets.filter(a => chosen[a.id])
  async function download() {
    setBusy(true); setError(null)
    try { const blob = await buildPrinterFile(selected, name); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'Hackathon-设备标签-DL888T.tspl'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000) }
    catch (e) { setError(e) } finally { setBusy(false) }
  }
  return <Page wide className="asset-labels-page">
    <div className="page-head no-print"><div className="stack-sm">{back}<h1 className="ui-h2">设备标签 · {name}</h1><p className="muted">60 × 40 mm · 单张标签</p></div></div>
    {error && <Alert tone="danger" title="无法生成标签">{errorMessage(error)}</Alert>}
    {addedIds.length > 0 && <div className="no-print"><p>已入库 {addedIds.length} 件，已显示 {visibleAssets.length} 件本次设备。<Link to={`/admin/materials/labels?model=${encodeURIComponent(modelId)}`} replace state={null}>查看该型号全部设备</Link></p>{visibleAssets.length < addedIds.length && <Alert tone="warn" title="部分入库设备暂未显示">请返回库存核对后再打印。</Alert>}</div>}
    {!visibleAssets.length ? <Empty mark="0" title={addedIds.length ? '本次设备暂未显示' : '这个型号还没有设备'} /> : <>
      <div className="label-toolbar no-print"><label className="check"><input type="checkbox" checked={selected.length === visibleAssets.length} onChange={e => setChosen(e.target.checked ? Object.fromEntries(visibleAssets.map(a => [a.id,true])) : {})} />全选 {visibleAssets.length} 台</label><span>已选 {selected.length} 台</span><div className="label-toolbar__actions"><button type="button" className="btn btn--ghost" disabled={!selected.length || busy} onClick={() => window.print()}>浏览器打印</button><button type="button" className="btn btn--primary" disabled={!selected.length || busy} onClick={download}>{busy ? '正在生成…' : `下载 DL-888T 文件（${selected.length} 张）`}</button></div></div>

      <div className="label-sheet">{visibleAssets.map(a => <label key={a.id} className={`label-sheet__item${chosen[a.id] ? ' is-selected' : ' is-not-selected'}${selected.at(-1)?.id === a.id ? ' is-last-selected' : ''}`}><span className="label-choice no-print"><input type="checkbox" aria-label={`选择 ${a.code}`} checked={!!chosen[a.id]} onChange={e => setChosen(prev => ({ ...prev, [a.id]: e.target.checked }))} />{a.code}</span><AssetLabelPreview asset={a} name={name} /></label>)}</div>
    </>}
  </Page>
}
