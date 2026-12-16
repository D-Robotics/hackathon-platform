const { fail } = require('./http')

function escapeSearch(value) {
    if (typeof value !== 'string' || value.length > 100 || value.includes('\0')) fail(400, '搜索内容无效')
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function csvCell(value) {
    let s = String(value ?? '')
    if (/^[\t\r\n]|^\s*[=+@-]/.test(s)) s = "'" + s
    return '"' + s.replace(/"/g, '""') + '"'
}

function attachment(res, name) {
    const safe = String(name || 'project-file').toWellFormed()
        .replace(/[\p{Cc}\p{Cf}/\\:"<>|?*]/gu, '_').replace(/^\.+/, '_')
        .slice(0, 180).toWellFormed()
    const encoded = encodeURIComponent(safe).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))
    res.set('X-Content-Type-Options', 'nosniff')
    res.set('Cache-Control', 'private, no-store')
    res.set('Content-Disposition', "attachment; filename=\"project-file\"; filename*=UTF-8''" + encoded)
}

module.exports = { escapeSearch, csvCell, attachment }
