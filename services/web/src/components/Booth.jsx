// The zone adds nothing when the code already starts with it (A区 + A-02): show the code alone.
// A plain number (A区 + 26) keeps its zone. Zone A区 / B区 is matched by its letters before 区.
export function zoneInCode(zone, code) {
  const key = zone.replace(/区$/, '').trim()
  return !!key && code.toUpperCase().startsWith(key.toUpperCase())
}

// Compact booth identity, shown once per page wherever a team or its project appears.
// The zone comes first, small, then the code as the large part. Teams without a booth render
// nothing at all: no placeholder codes are invented here.
export function BoothBadge({ booth, large = false }) {
  const code = (booth?.code || '').trim()
  if (!code) return null
  const rawZone = (booth?.zone || '').trim()
  const zone = zoneInCode(rawZone, code) ? '' : rawZone
  return (
    <span className={`booth-badge${large ? ' booth-badge--lg' : ''}`}>
      {zone && <small>{zone}</small>}
      <span className="mono">{code}</span>
    </span>
  )
}
