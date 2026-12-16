// CSV exports built in the browser from the list APIs: a BOM so Excel reads UTF-8, every cell
// quoted, and cells that look like formulas prefixed so spreadsheets do not evaluate them.
const cell = value => {
  let s = String(value ?? '')
  if (/^[\t\r\n]|^\s*[=+@-]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}

// columns: [[header, row => value], ...]
export const toCsv = (columns, rows) => '﻿' + [columns.map(([h]) => cell(h)).join(','), ...rows.map(r => columns.map(([, get]) => cell(get(r))).join(','))].join('\r\n') + '\r\n'

export function downloadCsv(name, columns, rows) {
  const url = URL.createObjectURL(new Blob([toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Every page of a paginated list: fetchPage(page, limit) resolves to { [key]: rows, pagination }.
export async function allPages(fetchPage, key = 'items', limit = 200) {
  const rows = []
  for (let page = 1; page <= 500; page++) {
    const r = await fetchPage(page, limit)
    rows.push(...(r[key] || []))
    if (!r.pagination?.hasMore) break
  }
  return rows
}

// Every row of a named list: listOf(list, 'judges') pages through list('judges', { page, limit }).
// The list function is passed in, so callers read it from their module at call time.
export const listOf = (list, name, params) => allPages((page, limit) => list(name, { ...params, page, limit }))
