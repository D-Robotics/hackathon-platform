// Badge colours (design/platform.css .badge--*), one meaning each across every page:
//   draft     grey    not started, withdrawn or retired
//   pending   orange  waiting for someone to act (solid, so it stands out)
//   review    blue    under way
//   accepted  violet  approved, waiting for the participant to confirm or collect (solid)
//   confirmed green   valid, finished or in good order (outlined)
//   done      green   the last step is complete (已签到, tinted)
//   waitlist  neutral set aside: on the waitlist, recused, locked by hand
//   rejected  red     refused, lost, failed or removed
// Pages look up these maps instead of choosing a colour themselves.

export const ROUND_TONE = { pending: 'draft', open: 'review', closed: 'confirmed' }
export const ROUND_LABEL = { pending: '未开始', open: '进行中', closed: '已锁定' }
export const PUBLISHED_TONE = { true: 'confirmed', false: 'draft' }

export const TEAM_TONE = { open: 'review', manual: 'waitlist', permanent: 'confirmed' }
export const PROJECT_TONE = { none: 'draft', draft: 'pending', submitted: 'confirmed', excluded: 'rejected' }

export const ASSET_TONE = { available: 'confirmed', reserved: 'accepted', loaned: 'review', maintenance: 'pending', lost: 'rejected', retired: 'draft' }
export const REQUEST_TONE = { pending: 'pending', approved: 'accepted', partiallyReturned: 'accepted', loaned: 'review', partiallyLoaned: 'review', returned: 'confirmed', damaged: 'pending', lost: 'rejected', mixedOutcome: 'rejected', rejected: 'rejected', cancelled: 'draft', released: 'draft' }
// The short stage in the organiser's request list: severity rides on the 损坏 / 丢失 tags.
export const REQUEST_STAGE_TONE = { pending: 'pending', approved: 'accepted', partiallyLoaned: 'review', loaned: 'review', partiallyReturned: 'review', returned: 'confirmed', damaged: 'confirmed', lost: 'confirmed', mixedOutcome: 'confirmed', released: 'draft', rejected: 'rejected', cancelled: 'draft' }


export const tone = (map, key) => map[key] || 'draft'
