import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CodeInput, isMobileTouch } from './codes'
import { Alert, ConfirmDialog, useToast } from './ui'
import { errorMessage, newIdempotencyKey } from '../lib/api'
import { allPages } from '../lib/csv'
import { personName } from '../lib/format'
import * as material from '../lib/material'
import { ASSET_TONE, tone } from '../lib/tones'

const MAX_QUEUE = 20
// Codeless returns go device by device, so a whole team's devices fit on one list.
const MAX_CODELESS = 100
const CONDITIONS = [['normal', '完好'], ['damaged', '损坏（送修）'], ['lost', '丢失']]

// 连续扫码批量借还 (V13): scan the participant once, then each asset in turn. The
// whole queue commits through the atomic batch API — any failed item rolls everything
// back, so the queue stays on screen for fixing instead of half-applying.
export default function BatchLending({ dir, onChanged }) {
  const toast = useToast()
  const [mode, setMode] = useState('borrow')
  const [person, setPerson] = useState(null) // { user, name, code }
  const [queue, setQueue] = useState([])
  const [personCode, setPersonCode] = useState('')
  const [assetCode, setAssetCode] = useState('')
  const [committing, setCommitting] = useState(false)
  const [scans, setScans] = useState(0) // lookups in flight
  const [error, setError] = useState(null)
  const [flash, setFlash] = useState('')
  // A change that would drop the scanned devices waits here for 确认: { title, label, body, apply }.
  const [switching, setSwitching] = useState(null)
  // An uncertain commit (network loss / 5xx): the exact payload and idempotency key
  // are frozen here and every edit is locked until a replay returns a known result.
  const [stuck, setStuck] = useState(null)
  const keyRef = useRef(null)
  // A scanner gun types into the focused field: once the participant is known the next scan is
  // a device, and after a commit it is the next participant.
  const personInput = useRef(null), assetInput = useRef(null)
  // Which field takes the next scan; applied once the fields are enabled again (after a commit).
  const [focusNext, setFocusNext] = useState(null)
  // 按队伍或姓名查找 (returns): stands in for the personal code when a participant cannot find it.
  const [find, setFind] = useState('')
  const [finding, setFinding] = useState(false)
  // StrictMode mounts effects twice: re-arm on setup, not only on first render.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // Mirrors for the async scan handlers below; each render keeps them current.
  const personRef = useRef(person)
  const queueRef = useRef(queue)
  personRef.current = person
  queueRef.current = queue
  // The atomic batch keeps its 20-device cap; codeless returns (no person, or a team found by name) do not.
  const cap = () => (mode === 'return' && (!personRef.current || personRef.current.searched) ? MAX_CODELESS : MAX_QUEUE)

  // Scan guns outpace the network: every scan is bound to a generation that is
  // bumped whenever its context (person, mode, queue) is replaced, so a late
  // response can never pollute the new state. Lookups run concurrently and every
  // unique asset response is retained — nothing is dropped for being "older".
  const genRef = useRef(0)
  // Asset ids currently on the list, updated synchronously so two lookups landing
  // in the same tick cannot both pass the duplicate check before a re-render.
  const knownRef = useRef(new Set())

  const recomputeQueue = useCallback((items, currentPerson, currentMode) => {
    const mapQueue = validate => items.map(i => typeof i.holder === 'string' && i.holder.startsWith('internal-custody:')
      ? { ...i, invalid: '该设备为内部领用托管，不可扫码办理' }
      : validate(i))
    const holder = currentPerson?.user
    const teamSet = new Set(currentPerson?.teamMembers || (holder ? [holder] : []))
    const isOwnOrTeam = i => {
      if (i.holder === holder) return true
      if (currentPerson?.teamId && i.quotaTeamId) return String(i.quotaTeamId) === String(currentPerson.teamId)
      return teamSet.has(i.holder)
    }
    if (currentMode === 'return') {
      // 无码归还: with no personal code scanned, any loaned device can be handed back at the desk.
      if (!currentPerson) {
        return mapQueue(i => {
          const invalid = i.state !== 'loaned' ? `当前状态是「${material.ASSET_STATE[i.state] || i.state}」，不是在借` : null
          return i.invalid === invalid ? i : { ...i, invalid }
        })
      }
      // Found by team or name: only that team's own loaned devices can go on the list.
      if (currentPerson.searched) {
        return mapQueue(i => {
          const invalid = i.state !== 'loaned' ? `当前状态是「${material.ASSET_STATE[i.state] || i.state}」，不是在借`
            : !teamSet.has(i.holder) ? `不在「${currentPerson.name}」的在借清单中` : null
          return i.invalid === invalid ? i : { ...i, invalid }
        })
      }
      if (Array.isArray(currentPerson?.loanedModels)) {
        const allowedByModel = new Map(currentPerson.loanedModels.map(m => [m.modelId, m.count]))
        const usedByModel = new Map()
        return mapQueue(i => {
          let invalid = null
          if (currentPerson?.eligible === false) {
            invalid = '该选手尚未确认参赛资格，不能办理代还'
          } else if (!['loaned', 'available', 'reserved'].includes(i.state)) {
            invalid = `当前状态是「${material.ASSET_STATE[i.state] || i.state}」，不可办理归还`
          } else {
            const allowed = allowedByModel.get(i.modelId) || 0
            const used = usedByModel.get(i.modelId) || 0
            if (allowed <= 0) {
              invalid = '该选手或团队当前没有在借此型号设备'
            } else if (used >= allowed) {
              invalid = `该型号仅余 ${allowed} 件在借待还，已超出在借数量`
            } else {
              usedByModel.set(i.modelId, used + 1)
            }
          }
          return i.invalid === invalid ? i : { ...i, invalid }
        })
      }
      return mapQueue(i => {
        let invalid = null
        if (currentPerson?.eligible === false) invalid = '该选手尚未确认参赛资格，不能办理代还'
        else if (i.state !== 'loaned') invalid = `当前状态是「${material.ASSET_STATE[i.state] || i.state}」，不是在借`
        else if (!isOwnOrTeam(i)) invalid = currentPerson?.teamName ? '借用人不是这位选手或同队成员' : '借用人不是这位选手'
        return i.invalid === invalid ? i : { ...i, invalid }
      })
    }
    if (!Array.isArray(currentPerson?.reservedModels)) {
      return mapQueue(i => {
        let invalid = null
        if (currentPerson?.eligible === false) invalid = '该选手尚未确认参赛资格，不能领取设备'
        else if (i.state !== 'reserved') invalid = `当前状态是「${material.ASSET_STATE[i.state] || i.state}」，不是待领取`
        else if (!isOwnOrTeam(i)) invalid = '预留对象不是这位选手'
        return i.invalid === invalid ? i : { ...i, invalid }
      })
    }
    const allowedByModel = new Map(currentPerson.reservedModels.map(m => [m.modelId, m.count]))
    const usedByModel = new Map()
    return mapQueue(i => {
      let invalid = null
      if (currentPerson?.eligible === false) {
        invalid = '该选手尚未确认参赛资格，不能领取设备'
      } else if (!['reserved', 'available'].includes(i.state)) {
        invalid = `当前状态是「${material.ASSET_STATE[i.state] || i.state}」，不可借出`
      } else {
        const allowed = allowedByModel.get(i.modelId) || 0
        const used = usedByModel.get(i.modelId) || 0
        if (allowed <= 0) {
          invalid = '该选手或团队没有此型号的待领取批准或预留'
        } else if (used >= allowed) {
          invalid = `该型号仅余 ${allowed} 件待领取，已超出批准数量`
        } else {
          usedByModel.set(i.modelId, used + 1)
        }
      }
      return i.invalid === invalid ? i : { ...i, invalid }
    })
  }, [])

  // Applies one scan response of the current generation. Throws for wrong-code
  // errors so the caller routes them to the shared error banner.
  const applyScan = (kind, r, code) => {
    if (kind === 'person') {
      if (r.type !== 'participant') throw Object.assign(new Error('这是设备码，请扫描选手的个人码'), { code: 'WRONG_CODE' })
      const prev = personRef.current
      const take = () => {
        if (!personRef.current || r.user !== personRef.current.user) genRef.current++
        // The visit token outlives the 30-second personal code for the rest of this desk visit.
        const nextPerson = {
          user: r.user,
          name: r.name,
          teamId: r.teamId || null,
          teamName: r.teamName || '',
          teamMembers: r.teamMembers,
          reservedModels: r.reservedModels,
          loanedModels: r.loanedModels,
          reservedAssets: r.reservedAssets || [],
          loanedAssets: r.loanedAssets || [],
          pinnedAssets: r.pinnedAssets,
          eligible: r.eligible !== false,
          code: r.visit || code,
        }
        setPerson(nextPerson)
        setQueue(cur => (cur.length ? recomputeQueue(cur, nextPerson, mode) : cur))
        setFlash(`已识别选手：${personName(r.name)}${r.teamName ? `（${r.teamName}）` : ''}`)
        setFocusNext('asset')
      }
      // A different person means a different lending desk visit: confirm before the
      // scanned devices are dropped. Rescanning the same person (an expired QR) keeps
      // the queue and only refreshes the code.
      if (prev && r.user !== prev.user && queueRef.current.length) {
        setSwitching({ title: `更换借用人为 ${personName(r.name)}？`, label: '更换借用人', body: `会清空已扫的 ${queueRef.current.length} 件设备。`, apply: () => { dropQueue(); take() } })
        return
      }
      take()
      return
    }
    if (r.type !== 'asset') throw Object.assign(new Error('这是个人码，请扫描设备标签上的设备码'), { code: 'WRONG_CODE' })
    const q = queueRef.current
    const modelLabel = dir.model(r.modelId)
    // A rapid double-scan of the same tag only ever adds the device once.
    const dup = i => i.assetId === r.id || i.code === r.code
    const existingUnlabeled = q.find(i => (i.assetId === r.id || i.code === r.code) && i.unlabeled)
    if (existingUnlabeled) {
      const pool = (mode === 'borrow' ? personRef.current?.reservedAssets : personRef.current?.loanedAssets) || []
      const alt = pool.find(a => a.modelId === r.modelId && a.id !== r.id && !knownRef.current.has(a.id) && !q.some(i => i.assetId === a.id || i.code === a.code))
      if (alt) {
        knownRef.current.add(alt.id)
        const swapped = q.map(i => i.assetId === existingUnlabeled.assetId
          ? { ...i, assetId: alt.id, code: alt.code, state: alt.state, version: alt.version, holder: alt.holder, quotaTeamId: alt.quotaTeamId ?? null, requestId: alt.requestId ?? null, hasRequestId: 'requestId' in alt }
          : i)
        const candidate = {
          assetId: r.id, code: r.code, modelId: r.modelId, state: r.state, version: r.version, holder: r.holder,
          quotaTeamId: r.quotaTeamId ?? null, requestId: r.requestId ?? null, hasRequestId: 'requestId' in r,
          accessoriesChecked: false, condition: 'normal', note: '', invalid: null, unlabeled: false,
        }
        const preview = recomputeQueue([...swapped, candidate], personRef.current, mode)
        setQueue(preview)
        setFlash(`已扫描 ${r.code}`)
        return { tone: 'ok', title: `已加入：${modelLabel}`, text: `编号 ${r.code} · 当前共 ${preview.length} 件` }
      }
    }
    if (knownRef.current.has(r.id) || q.some(dup)) {
      setFlash(`${r.code} 已在清单里`)
      return { tone: 'warn', title: `${r.code} 已在清单里`, text: modelLabel }
    }
    if (q.length >= cap()) {
      setFlash(`一次最多 ${cap()} 件，请先提交或移出部分设备`)
      return { tone: 'warn', title: '清单已达上限', text: `一次最多 ${cap()} 件，请先完成并提交` }
    }
    knownRef.current.add(r.id)
    const candidate = {
      assetId: r.id, code: r.code, modelId: r.modelId, state: r.state, version: r.version, holder: r.holder,
      quotaTeamId: r.quotaTeamId ?? null,
      requestId: r.requestId ?? null, hasRequestId: 'requestId' in r,
      accessoriesChecked: false, condition: 'normal', note: '', invalid: null,
    }
    const preview = recomputeQueue([...q, candidate], personRef.current, mode)
    const previewItem = preview.find(i => i.assetId === r.id)
    setQueue(cur => {
      if (cur.some(dup) || cur.length >= cap()) return cur
      return recomputeQueue([...cur, candidate], personRef.current, mode)
    })
    setFlash(`已扫描 ${r.code}`)
    if (previewItem?.invalid) {
      return { tone: 'danger', title: `${modelLabel}（${r.code}）不可办理`, text: `${previewItem.invalid}（稍后可在清单中移出）` }
    }
    return { tone: 'ok', title: `已加入：${modelLabel}`, text: `编号 ${r.code} · 当前共 ${preview.length} 件` }
  }
  const applyScanRef = useRef(applyScan)
  applyScanRef.current = applyScan

  // Fire the lookup immediately; the generation check, not a sequence number,
  // decides whether the response still belongs to what is on screen.
  const scan = useCallback(async (kind, code) => {
    if (!code || committing || stuck) return null
    if (kind === 'asset' && !personRef.current && mode !== 'return') {
      setFlash('请先扫描选手的个人码')
      return { tone: 'warn', title: '请先扫描选手个人码', text: '请先关闭相机扫到场选手的个人码，再连扫设备。' }
    }
    if (kind === 'asset' && queueRef.current.length >= cap()) {
      setFlash(`一次最多 ${cap()} 件，请先提交或移出部分设备`)
      return { tone: 'warn', title: '清单已达上限', text: `一次最多 ${cap()} 件，请先提交或移出部分设备` }
    }
    setError(null); setFlash('')
    // Clear the field now, synchronously — never in a late finally, which would
    // erase what the operator has typed while this lookup was in flight.
    if (kind === 'person') setPersonCode('')
    else setAssetCode('')
    const gen = genRef.current
    setScans(n => n + 1)
    try {
      const r = await material.scan(code)
      if (mounted.current && gen === genRef.current) return applyScanRef.current(kind, r, code)
      return null
    } catch (e) {
      if (mounted.current && gen === genRef.current) {
        setError(e)
        return { tone: 'danger', title: '识别未通过', text: e.code === 'WRONG_CODE' ? e.message : errorMessage(e) }
      }
      return null
    } finally {
      if (mounted.current) setScans(n => n - 1)
    }
  }, [committing, stuck, mode])

  const addUnlabeled = modelId => {
    if (!personRef.current || committing || stuck) return
    const q = queueRef.current
    if (q.length >= cap()) {
      setFlash(`一次最多 ${cap()} 件，请先提交或移出部分设备`)
      return
    }
    const pool = (mode === 'borrow' ? personRef.current.reservedAssets : personRef.current.loanedAssets) || []
    const target = pool.find(a => a.modelId === modelId && !knownRef.current.has(a.id) && !q.some(i => i.assetId === a.id || i.code === a.code))
    if (!target) {
      setFlash('该型号没有更多可直接加入的设备槽位')
      return
    }
    setError(null)
    knownRef.current.add(target.id)
    const candidate = {
      assetId: target.id, code: target.code, modelId: target.modelId, state: target.state, version: target.version, holder: target.holder,
      quotaTeamId: target.quotaTeamId ?? null,
      requestId: target.requestId ?? null, hasRequestId: 'requestId' in target,
      accessoriesChecked: false, condition: 'normal', note: '', invalid: null, unlabeled: true,
    }
    setQueue(cur => {
      if (cur.some(i => i.assetId === target.id || i.code === target.code) || cur.length >= cap()) return cur
      return recomputeQueue([...cur, candidate], personRef.current, mode)
    })
    setFlash(`已免码加入：${dir.model(modelId)}（${target.code}）`)
  }

  const patch = (assetId, change) => setQueue(q => q.map(i => (i.assetId === assetId ? { ...i, ...change } : i)))

  // Teams (and participants without a team) whose name or member names match what was typed.
  const findInput = useRef(null)
  const suggestions = useMemo(() => {
    const needle = find.trim().toLowerCase()
    if (!needle) return []
    const teams = new Map(), out = []
    for (const p of dir.people || []) if (p.teamName) { if (!teams.has(p.teamName)) teams.set(p.teamName, []); teams.get(p.teamName).push(p) }
    for (const [teamName, members] of teams) {
      if (teamName.toLowerCase().includes(needle) || members.some(p => personName(p.name).toLowerCase().includes(needle))) {
        out.push({ key: 't:' + teamName, label: teamName, teamName, members: members.map(p => p.id), query: teamName, detail: members.map(p => personName(p.name)).join('、') })
      }
    }
    for (const p of dir.people || []) {
      if (!p.teamName && personName(p.name).toLowerCase().includes(needle)) out.push({ key: 'p:' + p.id, label: personName(p.name), teamName: '', members: [p.id], query: p.name, detail: '未组队' })
    }
    return out.slice(0, 8)
  }, [find, dir.people])

  // Picking a team loads every device its members hold, like scanning a member's personal code.
  async function pickTarget(t) {
    if (committing || stuck || finding) return
    const load = async () => {
      setFinding(true); setError(null)
      try {
        const rows = await allPages((page, limit) => material.list('assets', { state: 'loaned', q: t.query, team: '1', page, limit }))
        const members = new Set(t.members)
        const loaned = rows.filter(a => members.has(a.holder))
        const byModel = new Map()
        for (const a of loaned) byModel.set(a.modelId, (byModel.get(a.modelId) || 0) + 1)
        genRef.current++
        knownRef.current = new Set()
        setQueue([])
        setPerson({
          user: null, searched: true, name: t.label, teamName: t.teamName, teamMembers: t.members, eligible: true, code: null,
          loanedModels: [...byModel].map(([modelId, count]) => ({ modelId, count })), loanedAssets: loaned, reservedModels: [], reservedAssets: [],
        })
        setFind('')
        setFlash(`已选择：${t.label}，在借 ${loaned.length} 件`)
        setFocusNext('asset')
      } catch (e) { setError(e) } finally { setFinding(false) }
    }
    if (queueRef.current.length) setSwitching({ title: `更换为 ${t.label}？`, label: '更换', body: `会清空已扫的 ${queueRef.current.length} 件设备。`, apply: load })
    else load()
  }

  // Every loaned device of the team found by name, onto the list in one go.
  const addAllLoaned = () => {
    const p = personRef.current
    if (!p || committing || stuck) return
    const q = queueRef.current
    const extra = (p.loanedAssets || []).filter(a => !knownRef.current.has(a.id) && !q.some(i => i.assetId === a.id || i.code === a.code)).slice(0, Math.max(0, cap() - q.length))
    if (!extra.length) return
    for (const a of extra) knownRef.current.add(a.id)
    const items = extra.map(a => ({
      assetId: a.id, code: a.code, modelId: a.modelId, state: a.state, version: a.version, holder: a.holder,
      quotaTeamId: a.quotaTeamId ?? null, requestId: a.requestId ?? null, hasRequestId: 'requestId' in a,
      accessoriesChecked: false, condition: 'normal', note: '', invalid: null, unlabeled: true,
    }))
    setQueue(cur => recomputeQueue([...cur, ...items], p, mode))
    setError(null)
    setFlash(`已加入 ${items.length} 件`)
  }
  const remove = assetId => {
    knownRef.current.delete(assetId)
    setQueue(q => recomputeQueue(q.filter(i => i.assetId !== assetId), personRef.current, mode))
  }

  // Pending scans belonged to the person or mode being replaced, so they are dropped too.
  function dropQueue() {
    genRef.current++
    knownRef.current = new Set()
    setQueue([])
  }

  function switchMode(next) {
    if (next === mode || stuck || committing) return
    const apply = () => { dropQueue(); setMode(next); setFlash('') }
    if (queue.length) setSwitching({ title: `切换到${next === 'borrow' ? '借出' : '归还'}？`, label: '切换', body: `会清空已扫的 ${queue.length} 件设备。`, apply })
    else apply()
  }

  const clearQueue = () => {
    genRef.current++ // in-flight scans must not land in the emptied queue
    knownRef.current = new Set()
    setQueue([]); setFlash('清单已清空')
  }

  const noteMissing = mode === 'return' && queue.some(i => i.condition !== 'normal' && !i.note.trim())
  const accessoriesMissing = queue.some(i => !i.accessoriesChecked)
  const looking = scans > 0
  const lock = committing || !!stuck
  useEffect(() => {
    if (!focusNext || lock) return
    if (!isMobileTouch()) ({ person: personInput, find: findInput }[focusNext] || assetInput).current?.focus()
    setFocusNext(null)
  }, [focusNext, lock])
  // Returns need no personal code: without one, or with a team found by name, each device is
  // returned on its own (the server still checks the device code).
  const codeless = mode === 'return' && (!person || !!person.searched)
  const ready = (!!person || codeless) && person?.eligible !== false && queue.length > 0 && !lock && !looking && queue.every(i => !i.invalid) && !noteMissing && !accessoriesMissing

  // 无码归还: one single return per device (the device code is still checked by the server).
  // Returned devices leave the list; a failed one stays with its reason and can be retried.
  async function commitCodeless() {
    setCommitting(true); setError(null)
    let ok = 0, failed = 0
    for (const i of queueRef.current) {
      try {
        await material.returnScanned(i, i.condition, i.note.trim())
        ok++
        knownRef.current.delete(i.assetId)
        setQueue(q => q.filter(x => x.assetId !== i.assetId))
      } catch (e) {
        failed++
        patch(i.assetId, { failed: errorMessage(e) })
      }
    }
    setCommitting(false)
    if (ok) toast(`已归还 ${ok} 件`)
    if (failed) setError(Object.assign(new Error(`${failed} 件未归还成功，请查看清单中的原因后重试或移出`), { code: 'WRONG_CODE' }))
    else if (personRef.current?.searched) { genRef.current++; knownRef.current = new Set(); setPerson(null); setFocusNext('find') }
    else setFocusNext('asset')
    if (ok) await onChanged?.()
  }

  async function commit() {
    if (committing || looking) return
    if (!stuck && !ready) return
    if (!stuck && codeless) return commitCodeless()
    setCommitting(true); setError(null)
    // The request stays byte-identical across uncertain retries: same body, same
    // idempotency key, so the server replays the first result instead of applying
    // the batch twice. It is only rebuilt (with a fresh key) after a known outcome.
    let req = stuck
    if (!req) {
      keyRef.current = keyRef.current || newIdempotencyKey()
      req = {
        mode, participantCode: person.code, key: keyRef.current,
        items: queue.map(i => ({
          assetId: i.assetId, version: i.version, assetCode: i.code, accessoriesChecked: i.accessoriesChecked,
          ...(mode === 'return' ? { condition: i.condition, ...(i.note.trim() ? { note: i.note.trim() } : {}) } : {}),
        })),
      }
    }
    try {
      const r = await (req.mode === 'borrow' ? material.checkoutBatch : material.returnBatch)(req.participantCode, req.items, req.key)
      toast(`已批量${req.mode === 'borrow' ? '借出' : '归还'} ${r.count ?? req.items.length} 件`)
      keyRef.current = null
      setStuck(null)
      genRef.current++ // drop scans still in flight from the settled visit
      knownRef.current = new Set()
      setQueue([]); setPerson(null)
      setFocusNext('person')
      await onChanged?.()
    } catch (e) {
      // ONLY an explicit HTTP 4xx is a known rejection: the server answered and
      // did not apply the batch, so correction (and a fresh QR/key) is safe.
      // Anything else — network loss, 5xx, or a non-ApiError such as a JSON parse
      // failure / truncated body, which can happen AFTER the server already
      // committed — leaves the outcome unknown.
      const status = e?.status
      if (status >= 400 && status < 500) {
        keyRef.current = null
        setStuck(null)
      } else {
        // Unknown whether the server applied it: freeze this exact request. Every
        // edit stays locked until a replay returns success or a known rejection.
        setStuck(req)
      }
      setError(e)
    } finally { setCommitting(false) }
  }

  return (
    <section className="card card--flush batch-lending" aria-label="扫码办理">
      <div className="notifications__head batch-lending__head">
        <div>
          <h2 className="card__title">扫码办理</h2>
        </div>
        <div className="tabs" role="tablist" aria-label="批量借还模式">
          <button type="button" role="tab" aria-selected={mode === 'borrow'} disabled={lock} onClick={() => switchMode('borrow')}>借出</button>
          <button type="button" role="tab" aria-selected={mode === 'return'} disabled={lock} onClick={() => switchMode('return')}>归还</button>
        </div>
      </div>
      <div className="batch-lending__body">
        {mode === 'return' && (
          <div className="batch-find" role="search" aria-label="按队伍或姓名查找">
            <label className="field__label" htmlFor="batch-find-input">按队伍或姓名查找（免个人码）</label>
            <input
              id="batch-find-input"
              ref={findInput}
              className="input"
              type="search"
              value={find}
              maxLength={50}
              placeholder="输入队伍名或选手姓名"
              disabled={lock || finding}
              onChange={e => setFind(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && suggestions[0]) { e.preventDefault(); pickTarget(suggestions[0]) } }}
            />
            {finding && <p className="muted small">正在读取在借设备…</p>}
            {find.trim() && !finding && (
              suggestions.length ? (
                <ul className="batch-find__list" aria-label="查找结果">
                  {suggestions.map(s => (
                    <li key={s.key}>
                      <button type="button" className="batch-find__item" disabled={lock} onClick={() => pickTarget(s)}>
                        <b>{s.label}</b><span className="muted small">{s.detail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="muted small">没有匹配的队伍或选手。</p>
            )}
          </div>
        )}
        <div className="batch-lending__scans">
          <CodeInput
            label={mode === 'return' ? '选手个人码（归还可不扫）' : '选手个人码'}
            inputRef={personInput}
            hint={person ? (person.searched ? `已选择：${person.name}（按名称查找，无需个人码）` : `已识别：${personName(person.name)}${person.teamName ? ` · ${person.teamName}` : ''}`) : mode === 'return' ? '选填：选手找不到个人码时，用上方按队伍或姓名查找' : '第 1 步：先扫到场选手的动态个人码'}
            value={personCode}
            onChange={setPersonCode}
            onEnter={code => scan('person', code)}
            scannerTitle="扫描选手个人码"
            primary={!person && mode !== 'return'}
            disabled={lock}
          />
          <CodeInput
            acceptBarcode
            label="设备码"
            inputRef={assetInput}
            hint={`清单 ${queue.length} / ${cap()} 件 · ${person ? '有标连扫，无标点下方「+ 无标加入」' : mode === 'return' ? '也可不选队伍，直接连扫设备标签归还' : '无标签设备：先扫选手码后点「+ 无标加入」'}`}
            value={assetCode}
            onChange={setAssetCode}
            onEnter={code => scan('asset', code)}
            onContinuousScan={code => scan('asset', code)}
            continuousLabel="连扫设备已开启：逐件对准标签二维码或条形码，扫齐后点下方完成"
            scannerTitle={`连扫设备码（${mode === 'borrow' ? '借出' : '归还'}）`}
            primary={!!person || mode === 'return'}
            disabled={lock}
          />
        </div>
        {person && person.eligible === false && (
          <Alert tone="danger" title="尚未确认参赛资格">该选手尚未完成参赛确认，无法办理扫码借还。</Alert>
        )}
        {mode === 'borrow' && person && Array.isArray(person.reservedModels) && (
          <div className="batch-lending__entitlements muted small" role="region" aria-label="待领取设备清单">
            {person.reservedModels.length > 0 ? (
              <div className="batch-entitlement__wrap">
                <div><b>待领清单</b>（同型号任意标签通扫自动对调；无标签可点右侧免码加入）：</div>
                <div className="batch-entitlement__list">
                  {person.reservedModels.map(m => {
                    const picked = queue.filter(i => i.modelId === m.modelId && !i.invalid).length
                    const pool = person.reservedAssets || []
                    const hasSlot = picked < m.count && pool.some(a => a.modelId === m.modelId && !queue.some(i => i.assetId === a.id || i.code === a.code))
                    return (
                      <div key={m.modelId} className="batch-entitlement__item">
                        <span><b>{dir.model(m.modelId)}</b> × {m.count}（已扫 {picked}/{m.count}）</span>
                        {pool.some(a => a.modelId === m.modelId) && (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm batch-entitlement__add"
                            aria-label={`无标加入 ${dir.model(m.modelId)}`}
                            disabled={lock || !hasSlot || queue.length >= cap() || person.eligible === false}
                            onClick={() => addUnlabeled(m.modelId)}
                          >
                            {picked >= m.count ? '已齐' : '+ 无标加入'}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <span>该选手及所在团队当前没有待领取的已批准或预留设备。</span>
            )}
          </div>
        )}
        {mode === 'return' && person && Array.isArray(person.loanedModels) && (
          <div className="batch-lending__entitlements muted small" role="region" aria-label="在借设备清单">
            {person.loanedModels.length > 0 ? (
              <div className="batch-entitlement__wrap">
                <div><b>在借清单</b>{person.searched ? `（${person.name} 共 ${person.loanedAssets.length} 件；可一键全部加入，或逐件扫标签核对）：` : '（同型号任意标签通扫自动对调归还；无标签可点右侧免码加入）：'}</div>
                {person.searched && (
                  <div>
                    <button type="button" className="btn btn--primary btn--sm" disabled={lock || person.loanedAssets.every(a => queue.some(i => i.assetId === a.id))} onClick={addAllLoaned}>
                      {person.loanedAssets.every(a => queue.some(i => i.assetId === a.id)) ? '已全部加入' : `全部加入清单（${person.loanedAssets.length} 件）`}
                    </button>
                  </div>
                )}
                <div className="batch-entitlement__list">
                  {person.loanedModels.map(m => {
                    const picked = queue.filter(i => i.modelId === m.modelId && !i.invalid).length
                    const pool = person.loanedAssets || []
                    const hasSlot = picked < m.count && pool.some(a => a.modelId === m.modelId && !queue.some(i => i.assetId === a.id || i.code === a.code))
                    return (
                      <div key={m.modelId} className="batch-entitlement__item">
                        <span><b>{dir.model(m.modelId)}</b> × {m.count}（已扫 {picked}/{m.count}）</span>
                        {pool.some(a => a.modelId === m.modelId) && (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm batch-entitlement__add"
                            aria-label={`无标加入 ${dir.model(m.modelId)}`}
                            disabled={lock || !hasSlot || queue.length >= cap() || person.eligible === false}
                            onClick={() => addUnlabeled(m.modelId)}
                          >
                            {picked >= m.count ? '已齐' : '+ 无标加入'}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <span>{person.searched ? `${person.name} 当前没有在借设备。` : '该选手及所在团队当前没有在借设备。'}</span>
            )}
          </div>
        )}
        {stuck && <Alert tone="warn" title="提交结果未知，已锁定清单" />}
        {flash && <p className="batch-lending__flash" role="status">{flash}</p>}
        {error && <Alert tone="danger" title="扫码或提交没有完成">{error.code === 'WRONG_CODE' ? error.message : errorMessage(error)}</Alert>}
        {queue.length >= 2 && (
          <div className="batch-queue__bulk">
            <span className="muted small">已扫入 {queue.length} 件设备，当面清点电源与线材附件后可一键勾选</span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={lock}
              onClick={() => {
                const checkAll = accessoriesMissing
                setQueue(q => q.map(i => ({ ...i, accessoriesChecked: checkAll })))
              }}
            >
              {accessoriesMissing ? '全选「附件已核对」' : '取消全选核对'}
            </button>
          </div>
        )}
        {queue.length > 0 && (
          <ul className="batch-queue">
            {queue.map(i => (
              <li key={i.assetId} className={i.invalid ? 'is-invalid' : ''}>
                <div className="batch-queue__main">
                  <b className="mono">{i.code}</b>
                  <span className="wrap">{dir.model(i.modelId)}</span>
                  <span className={`badge badge--${tone(ASSET_TONE, i.state)}`}>{material.ASSET_STATE[i.state] || i.state}</span>
                  {i.unlabeled && <span className="badge badge--draft">{person?.searched ? '未扫标签' : '无标免码'}</span>}
                  {codeless && i.holder && dir.person && <span className="muted small">借用人 {dir.person(i.holder)}</span>}
                  {i.invalid && <span className="field__error">{i.invalid}</span>}
                  {i.failed && !i.invalid && <span className="field__error">未归还：{i.failed}</span>}
                </div>
                <div className="batch-queue__controls">
                  <label className="check"><input type="checkbox" checked={i.accessoriesChecked} disabled={lock} onChange={e => patch(i.assetId, { accessoriesChecked: e.target.checked })} /><span>附件已核对</span></label>
                  {mode === 'return' && <>
                    {/* The same boxes as a single 归还 dialog, one set per device. */}
                    <div className="row batch-queue__condition" role="radiogroup" aria-label={`${i.code} 归还结果`}>
                      {CONDITIONS.map(([value, label]) => <label key={value} className="check"><input type="radio" name={`condition-${i.assetId}`} checked={i.condition === value} disabled={lock} onChange={() => patch(i.assetId, { condition: value })} /><span>{label}</span></label>)}
                    </div>
                    {i.condition !== 'normal' && <input className="input" value={i.note} maxLength={500} placeholder="说明损坏或丢失情况" aria-label={`${i.code} 归还说明`} disabled={lock} onChange={e => patch(i.assetId, { note: e.target.value })} />}
                  </>}
                  <button type="button" className="btn btn--quiet btn--sm" disabled={lock} onClick={() => remove(i.assetId)}>移出</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="batch-lending__foot">
          <span className="muted small">
            {looking && '正在识别扫码结果… '}
            {noteMissing && '有损坏或丢失的设备需要填写说明。'}
            {accessoriesMissing && '有设备未勾选「附件已核对」。'}
            {queue.some(i => i.invalid) ? (codeless ? ' 请移出不在借的设备。' : ' 请移出不符的设备，或更换选手。') : ''}
          </span>
          <span className="toolbar__spacer" />
          <button type="button" className="btn btn--quiet btn--sm" disabled={lock || (!queue.length && scans === 0)} onClick={clearQueue}>清空清单</button>
          <button type="button" className="btn btn--primary btn--sm" disabled={committing || looking || (!stuck && !ready)} onClick={commit}>
            {committing ? '提交中…' : `确认批量${mode === 'borrow' ? '借出' : '归还'}${queue.length ? `（${queue.length} 件）` : ''}`}
          </button>
        </div>
      </div>
      <ConfirmDialog open={!!switching} title={switching?.title} confirmLabel={switching?.label} tone="danger" onConfirm={() => { switching.apply(); setSwitching(null) }} onCancel={() => setSwitching(null)}>
        {switching?.body && <p>{switching.body}</p>}
      </ConfirmDialog>
    </section>
  )
}
