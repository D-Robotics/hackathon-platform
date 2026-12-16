import { publicGuidesEnabled } from './guides.js'
// Event slug supplied at build time by Vite or the deployment environment.
export const EVENT_SLUG = import.meta.env.VITE_DDC_EVENT_SLUG || 'hackathon-demo'

// Public path prefix when the whole platform sits below the origin root (dev serves under /dev).
// VITE_PUBLIC_PATH, when defined at build time, wins — including the empty string, which pins the
// formal root even for bundles built under /landing/ (homepage). Otherwise it is derived from the
// build base (/dev/app/ → /dev; empty in production).
const BASE = import.meta.env.BASE_URL
export const SITE_PATH = typeof import.meta.env.VITE_PUBLIC_PATH === 'string'
  ? import.meta.env.VITE_PUBLIC_PATH.replace(/\/$/, '')
  : BASE.replace(/\/app\/$/, '').replace(/\/$/, '')
export const PUBLIC_PATH = SITE_PATH

export const CLEAN_PATHS = (BASE === '/' || BASE === SITE_PATH + '/')
export const NORMAL_APP_PATH = SITE_PATH

export const SITE_HOME = SITE_PATH + '/'

export const PUBLIC_GUIDES_ENABLED = publicGuidesEnabled({ enabled: import.meta.env.VITE_PUBLIC_GUIDES_ENABLED })

// Handbook publication is independent of the project submission guide.
export const HANDBOOK_ENABLED = import.meta.env.VITE_HANDBOOK_ENABLED !== 'false'


// Optional read-only public gallery API base for dev preview (unset in production).
export const GALLERY_API_ORIGIN = import.meta.env.VITE_GALLERY_PREVIEW_EVENT ? `/api/ddc/events/${encodeURIComponent(import.meta.env.VITE_GALLERY_PREVIEW_EVENT)}` : ""
