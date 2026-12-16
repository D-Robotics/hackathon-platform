import { Alert } from './ui'

export default function ReturnRequest({ request, canResubmit = true }) {
  return <Alert tone="warn" title="审核说明">
    <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{request?.message || (canResubmit ? '可修改报名资料后重新提交审核。' : '本次报名未通过，无法再次提交。')}</span>
  </Alert>
}
