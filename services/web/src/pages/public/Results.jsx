import { useCallback, useEffect, useState } from 'react'
import { Page } from '../../components/Shell'
import { Alert, Empty, Loading } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import * as ddc from '../../lib/ddc'
import { formatFull } from '../../lib/format'

// Public results: rank, project name and total of the round the organisers published. No login.
export default function Results() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    try { setData(await ddc.results({ limit: 200 })); setError(null) } catch (e) { setError(e) }
  }, [])
  useEffect(() => { load() }, [load])

  const showRank = data?.publicFields?.showRank !== false && data?.results.some(r => r.rank != null)
  const showScore = data?.publicFields?.showScore !== false && data?.results.some(r => r.total != null)
  return (
    <Page>
      <div className="page-head">
        <div>

          <h1 className="ui-h2">{data?.round === 'prelim' ? '初评结果' : '结果公示'}</h1>
          {data?.publishedAt && <p className="muted">{formatFull(data.publishedAt)} 发布</p>}
        </div>
      </div>
      {error && <Alert tone="danger" title="无法加载结果" action={<button className="btn btn--ghost btn--sm" onClick={load}>重试</button>}>{errorMessage(error)}</Alert>}
      {!data && !error && <Loading />}
      {data && !data.results.length && <div className="card"><Empty mark="—" title="结果尚未公示" /></div>}
      {data && data.results.length > 0 && (
        <div className="card card--flush">
          <div className="table-wrap">
            <table className="table results">
              <thead><tr>{showRank && <th>名次</th>}<th>作品</th>{showScore && <th className="num">总分</th>}</tr></thead>
              <tbody>
                {data.results.map(r => (
                  <tr key={r.project} className={showRank && r.rank != null && r.rank <= 3 ? `results__top results__top--${r.rank}` : undefined}>
                    {showRank && r.rank != null && <td className="num results__rank">{r.rank}</td>}
                    <td className="wrap"><b>{r.name}</b></td>
                    {showScore && r.total != null && <td className="num">{r.total}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-foot"><span>共 {data.pagination.total} 件作品</span></div>
        </div>
      )}
    </Page>
  )
}
