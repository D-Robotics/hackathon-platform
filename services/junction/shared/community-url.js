// URL normalizes alternative IPv4 spellings and compresses IPv6 before inspection.
// This validates a link for display. It does not resolve DNS or follow redirects.
module.exports = function validCommunityUrl(value) {
 if (typeof value !== 'string' || value.length > 300 || !/^https:\/\/[^/?#]/i.test(value) ||
     /[\s\\]/.test(value) || value.split(/[/?#]/)[2].includes('@')) return false
 let url
 try { url = new URL(value) } catch { return false }
 const host = url.hostname.replace(/\.$/, '')
 if (url.protocol !== 'https:' || url.username || url.password || url.port === '0') return false
 if (host.startsWith('[')) {
  // Global unicast only. Exclude transition and documentation ranges.
  return /^\[[23][0-9a-f]{3}:/.test(host) && !/^\[(?:2002:|2001:(?:0?:|db8:)|3fff:)/.test(host)
 }
 if (/^\d+(\.\d+){3}$/.test(host)) {
  const [a,b,c] = host.split('.').map(Number)
  return !([0,10,127].includes(a) || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
   (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
   (a === 192 && (b === 168 || b === 0 && [0,2].includes(c))) ||
   (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) ||
   (a === 203 && b === 0 && c === 113))
 }
 return host.length <= 253 && host.includes('.') &&
  !/(^|\.)(localhost|local|internal|lan|home|home\.arpa|localdomain|intranet)$/.test(host) &&
  host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
}
