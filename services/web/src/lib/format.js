// Every time on the platform reads and is entered in Beijing time, whatever the viewer's own
// time zone, so organisers in different places see and set the same moments.
export const TIME_ZONE = 'Asia/Shanghai'
const OFFSET_MS = 8 * 3600000 // China has no daylight saving time
const format = options => new Intl.DateTimeFormat('zh-CN', { ...options, timeZone: TIME_ZONE, hour12: false })
const dateTime = format({ month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const fullDateTime = format({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
const time = format({ hour: '2-digit', minute: '2-digit' })
const clock = format({ hour: '2-digit', minute: '2-digit', second: '2-digit' })

const parse = value => (value ? new Date(value) : null)
const valid = d => d && !Number.isNaN(+d)

export const formatDateTime = value => { const d = parse(value); return valid(d) ? dateTime.format(d) : '' }
export const formatFull = value => { const d = parse(value); return valid(d) ? fullDateTime.format(d) : '' }
export const formatTime = value => { const d = parse(value); return valid(d) ? time.format(d) : '' }
export const formatClock = value => { const d = parse(value); return valid(d) ? clock.format(d) : '' }

// <input type="datetime-local"> holds a wall-clock time without a zone; here it is Beijing
// time. The API uses ISO 8601 UTC.
export function toLocalInput(value) {
  const d = parse(value)
  return valid(d) ? new Date(+d + OFFSET_MS).toISOString().slice(0, 16) : ''
}

export function fromLocalInput(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null
  const d = new Date(`${value.length === 16 ? value + ':00' : value}+08:00`)
  return valid(d) ? d.toISOString() : null
}

export const timeZoneName = () => '北京时间'

// The team API joins last and first name with a space ("林 二"); Chinese names read without it.
export const personName = name => (name || '').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu, '$1')
