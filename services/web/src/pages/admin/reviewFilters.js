export const REVIEW_TABS = [
  { key: '', label: '全部', status: '', stage: '' },
  { key: 'incomplete', label: '草稿', status: 'incomplete', stage: '' },
  { key: 'review', label: '待审核', status: 'pending', stage: 'review' },
  { key: 'waitlist', label: '候补', status: 'pending', stage: 'waitlist' },
  { key: 'accepted', label: '已录取', status: 'accepted', stage: '' },
  { key: 'confirmed', label: '已确认参赛', status: 'confirmed', stage: '' },
  { key: 'checkedIn', label: '已签到', status: 'checkedIn', stage: '' },
  { key: 'rejected', label: '未通过', status: 'rejected', stage: '' },
  { key: 'cancelled', label: '已放弃', status: 'cancelled', stage: '' },
]

// Suggestions are independent inputs, not an automatically inferred admission verdict.
export const VERDICT_TABS = [
  {key:'',label:'全部'}, {key:'none',label:'尚无建议'}, {key:'accepted',label:'建议录取'},
  {key:'waitlist',label:'建议候补'}, {key:'rejected',label:'建议不录取'},
]
export const AGREEMENT_TABS = [
  {key:'',label:'全部'}, {key:'single',label:'仅一人建议'},
  {key:'unanimous',label:'意见一致'}, {key:'mixed',label:'意见不一致'},
]
export const MY_REVIEW_TABS = [
  {key:'',label:'全部'}, {key:'reviewed',label:'我已审核'}, {key:'unreviewed',label:'我未审核'},
]
export function reviewTab(params) {
  const status=params.get('status'), stage=params.get('stage')
  const key=status==='pending' ? (stage==='waitlist' ? 'waitlist':'review') : status || ''
  return REVIEW_TABS.find(t=>t.key===key) || REVIEW_TABS[0]
}
export function reviewFilters(params) {
  const {status,stage}=reviewTab(params), pending=status==='pending'
  const suggestion=pending && VERDICT_TABS.some(t=>t.key===params.get('suggestion')) ? params.get('suggestion') : ''
  const consensus=pending && suggestion!=='none' && AGREEMENT_TABS.some(t=>t.key===params.get('consensus')) ? params.get('consensus') : ''
  const myReview=MY_REVIEW_TABS.some(t=>t.key===params.get('myReview')) ? params.get('myReview') : ''
  return {status,stage,q:params.get('q') || '',
    ...(params.get('referral') ? {referral:params.get('referral')} : {}),
    ...(suggestion ? {suggestion}:{}), ...(consensus ? {consensus}:{}),
    ...(myReview ? {myReview}:{}),
    ...(pending && params.get('sort')==='votes' && suggestion!=='none' ? {sort:'votes'}:{}),
    page:Math.max(1,Number(params.get('page')) || 1)}
}
