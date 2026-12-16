import { captureReferral } from './referral-entry'
import { captureConferenceEntry } from './conference-return'
// Capture before React Router constructs its route tree, then remove tracking arguments.
if (/\/apply\/?$/.test(window.location.pathname)) {
  const url=new URL(window.location.href)
  captureReferral(url.search)
  if (captureConferenceEntry(url.search)) {
    for (const key of ['channel','source','uid']) url.searchParams.delete(key)
  } else if (url.searchParams.has('uid')) url.searchParams.delete('uid')
  url.searchParams.delete('ref')
  window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash)
}
