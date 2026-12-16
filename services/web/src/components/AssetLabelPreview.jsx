import { useEffect, useRef, useState } from 'react'
import { drawAssetLabel, loadLabelLogo, LABEL_WIDTH, LABEL_HEIGHT } from '../lib/asset-label-print'

export default function AssetLabelPreview({ asset, name }) {
  const ref = useRef(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    loadLabelLogo().then(logo => {
      if (active) drawAssetLabel(ref.current, asset, name, logo)
    }).catch(error => {
      if (active) setError(error.message || '标签预览加载失败')
    })
    return () => { active = false }
  }, [asset, name])
  return <>{error && <span role="alert">{error}</span>}<canvas ref={ref} width={LABEL_WIDTH} height={LABEL_HEIGHT} style={{ width: '100%', maxWidth: LABEL_WIDTH, height: 'auto', display: 'block', marginInline: 'auto' }} role="img" aria-label={`${asset.code} 的设备标签`} /></>
}
