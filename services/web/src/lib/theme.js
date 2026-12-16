// Light by default, like the activity site; a visitor's choice of dark is remembered per browser.
// index.html applies the stored choice before the app loads so the page never flashes light first.
export const THEME_KEY = 'ddc.theme'

export function storedTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light' } catch { return 'light' }
}

export function saveTheme(theme) {
  if (theme === 'dark') document.documentElement.dataset.theme = 'dark'
  else delete document.documentElement.dataset.theme
  try { localStorage.setItem(THEME_KEY, theme) } catch { /* Storage blocked: the choice lasts until the page reloads. */ }
}
