#!/usr/bin/env node
// Design Hillclimb · the check of a step (check 1.0.0).
//
//   node check.mjs          checks what your step changed: prints OK, or what to fix
//   node check.mjs --todo   prints whose turn it is, the role, the exact capture command and the rules
//   node check.mjs --tally  prints every round's votes and verdict (for people)
//
// A Relay step runs the copy pinned in the capsule (bash ../check.sh), never the
// one in its own tree. The capsule's check command sets HC_PIN to the pinned
// commit: target.json, BRIEF.md and ROLES.md are read from it, so no step can
// change the rules the next one gets. The script compares the working tree with
// the commit the step started from and only reads, except _site/index.html: the
// report the platform shows in the step's Preview tab (git-ignored).
// No dependencies: plain Node 18 or later.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const VERSION = '1.3.0'
const RELAY_EMAIL = 'relay@llmtimemachine.com' // committer of every step the platform replays or pushes
const MATCH = 0.003 // the share of pixels a judge's captures may differ from the committed ones
const SIDES = ['A', 'B']
const SEVERITIES = ['high', 'medium', 'low']
const PROTECTED = ['target.json', 'BRIEF.md', 'ROLES.md', 'check.mjs', 'shoot.mjs', 'README.md', '.gitignore']

const ROOT = (() => {
  try { return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
})()
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })
const tryGit = (...args) => { try { return git(...args) } catch { return null } }
const CMD = ROOT && resolve(process.argv[1] || '').startsWith(`${ROOT}/`) ? 'node check.mjs' : 'bash ../check.sh'
const sha256 = b => createHash('sha256').update(b).digest('hex')
const isObj = v => v && typeof v === 'object' && !Array.isArray(v)
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

/* ── The rules, from the pinned commit ── */

const PIN = (process.env.HC_PIN || '').trim()
function docText(name) {
  if (PIN) return /^[0-9a-f]{7,40}$/.test(PIN) ? tryGit('show', `${PIN}:${name}`) : null
  for (const dir of [dirname(resolve(process.argv[1] || '.')), ROOT]) {
    const p = dir && join(dir, name)
    if (p && existsSync(p)) return readFileSync(p, 'utf8')
  }
  return null
}
function mdSections(text, keep) {
  const out = []
  let on = false, fence = false
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('```')) fence = !fence
    else if (!fence && line.startsWith('## ')) on = keep(line.slice(3).trim())
    if (on) out.push(line)
  }
  return out.join('\n').trim()
}

/* ── The step ── */

// The commit this step started from: the last step the platform replayed or
// pushed (committed as RELAY_EMAIL), else the Relay's base, else what was cloned.
function stepBase() {
  if (/^[0-9a-f]{40}$/.test(process.env.HC_BASE || '')) return process.env.HC_BASE
  const log = tryGit('log', '--format=%H %ce', '-n', '2000')
  if (log == null) return null
  for (const line of log.trim().split('\n')) {
    const [sha, email] = line.split(' ')
    if (email === RELAY_EMAIL) return sha
  }
  const env = /^[0-9a-f]{40}$/.test(process.env.REPO_BASE || '') ? process.env.REPO_BASE : null
  return env || tryGit('rev-parse', '--verify', '-q', '@{upstream}')?.trim() || tryGit('rev-parse', 'HEAD')?.trim() || null
}
function stepChanges(base) {
  const changes = new Map()
  const diff = git('diff', '--no-renames', '--no-ext-diff', '--name-status', '-z', base).split('\0')
  for (let i = 0; i + 1 < diff.length; i += 2) changes.set(diff[i + 1], diff[i][0])
  for (const p of git('ls-files', '-o', '--exclude-standard', '-z').split('\0')) if (p) changes.set(p, 'A')
  return changes
}

// Two views of the repository: as the step found it, and as it leaves it.
function viewAt(base) {
  const files = new Set(git('ls-tree', '-r', '-z', '--name-only', base).split('\0').filter(Boolean))
  return { files, text: p => (files.has(p) ? tryGit('show', `${base}:${p}`) : null), bytes: p => (files.has(p) ? execFileSync('git', ['show', `${base}:${p}`], { cwd: ROOT, maxBuffer: 64 << 20 }) : null) }
}
function viewTree() {
  const files = new Set(git('ls-files', '-co', '--exclude-standard', '-z').split('\0').filter(p => p && existsSync(join(ROOT, p))))
  return { files, text: p => (files.has(p) ? readFileSync(join(ROOT, p), 'utf8') : null), bytes: p => (files.has(p) ? readFileSync(join(ROOT, p)) : null) }
}
const parse = s => { if (s == null) return undefined; try { return JSON.parse(s) } catch { return undefined } }

// A patch as the capture script hashes it.
function patchOf(view, dir) {
  const css = view.text(`${dir}/style.css`) ?? ''
  const raw = view.text(`${dir}/text.json`)
  const text = raw != null && raw.trim() ? parse(raw) : {}
  return { css, text, hash: sha256(JSON.stringify({ css, text })) }
}
const samePatch = (a, b) => a.css === b.css && JSON.stringify(a.text) === JSON.stringify(b.text)

// The model of the commit that added a file, from the platform's trailer.
function modelOf(path) {
  const log = tryGit('log', '--diff-filter=A', '--format=%B%x00', '-n', '1', '--', path)
  return log?.match(/^Model: (.+)$/m)?.[1]?.trim() || null
}
// One model, however a client spells it: anthropic/claude-haiku-5.5,
// claude-haiku-5-5, claude-haiku-5-5[1m] and openrouter/... are the same.
const modelKey = m => String(m).toLowerCase().trim().replace(/\[[^\]]*\]$/, '').replace(/^.*\//, '').replace(/[._:\s]+/g, '-').replace(/-\d{8}$/, '')
const sameModel = (a, b) => !!a && !!b && modelKey(a) === modelKey(b)

/* ── Rounds, votes and verdicts ── */

// The jury of round n: how many judges, and how many must prefer the new
// version. target.json may change it from a given round on ("jury"); a jury
// of two needs both, which was the rule before.
function juryOf(T, n) {
  const steps = Array.isArray(T.jury) && T.jury.length ? T.jury : [{ from_round: 0, judges: T.judges ?? 2, majority: T.judges ?? 2 }]
  const j = steps.filter(x => x.from_round <= n).sort((a, b) => b.from_round - a.from_round)[0] || steps[0]
  return { judges: j.judges, majority: j.majority ?? j.judges, early: !!j.early }
}
const seatsOf = (T, n) => Array.from({ length: juryOf(T, n).judges }, (_, i) => String(i + 1))

function rounds(view, T) {
  const out = new Map()
  for (const p of view.files) {
    const m = p.match(/^jury\/round-(\d+)\/(.+)$/)
    if (!m) continue
    const n = Number(m[1])
    if (!out.has(n)) out.set(n, { n, shot: false, judges: {}, metas: {} })
    const r = out.get(n)
    if (m[2] === 'shots/manifest.json') { r.shot = true; r.manifest = parse(view.text(p)) }
    const j = m[2].match(/^judge-(\d)\.json$/)
    if (j) r.judges[j[1]] = parse(view.text(p)) ?? null
    const k = m[2].match(/^judge-(\d)\.meta\.json$/)
    if (k) r.metas[k[1]] = parse(view.text(p)) ?? null
  }
  // Seats taken in order: judge 1, then 2, then 3.
  for (const r of out.values()) {
    r.present = []
    for (const s of seatsOf(T, r.n)) { if (isObj(r.judges[s]) && isObj(r.metas[s])) r.present.push(s); else break }
    r.full = r.present.length === seatsOf(T, r.n).length
    r.complete = r.full
  }
  // A jury that may stop early: the round is decided as soon as the judges
  // still to come could no longer change the outcome.
  const noise = noiseOf(T, out)
  for (const r of out.values()) if (r.n > 0 && !r.full && r.present.length && juryOf(T, r.n).early && noise != null) r.complete = !!outcome(T, r, noise).decided
  return out
}

// The outcome of the votes cast so far. decided: the missing judges, whatever
// they say, cannot change it.
function outcome(T, r, noise) {
  const jury = juryOf(T, r.n)
  const votes = r.present.map(s => vote(T, r, s))
  const counts = v => !v.recorded || sameModel(v.declared, v.recorded)
  const valid = votes.filter(counts)
  const left = jury.judges - votes.length
  const yes = valid.filter(v => v.pick === 'new').length
  const blocking = jury.judges - jury.majority + 1
  const falls = Object.fromEntries((votes[0]?.keys || []).map(k => [k, valid.filter(v => v.kept[k] - v.new[k] > noise)]))
  const blocked = Object.values(falls).some(f => f.length >= blocking)
  const won = yes >= jury.majority && Object.values(falls).every(f => f.length + left < blocking)
  const lost = blocked || yes + left < jury.majority
  return { jury, votes, counts, valid, left, yes, blocking, falls, decided: won || lost }
}

// One judge's vote, seen as kept/new rather than A/B.
function vote(T, r, seat) {
  const j = r.judges[seat], meta = r.metas[seat]
  const newL = meta.mapping.A === 'new' ? 'A' : 'B', keptL = newL === 'A' ? 'B' : 'A'
  const pick = j.better?.overall === newL ? 'new' : j.better?.overall === keptL ? 'kept' : 'same'
  const keys = [...T.criteria.map(c => c.key), 'overall']
  const kept = Object.fromEntries(keys.map(k => [k, j.scores?.[keptL]?.[k]]))
  const neu = Object.fromEntries(keys.map(k => [k, j.scores?.[newL]?.[k]]))
  const declared = j.model, recorded = modelOf(`jury/round-${r.n}/judge-${seat}.json`)
  return { seat, pick, kept, new: neu, keys, newL, keptL, verdict: j.verdict, findings: j.findings || [], declared, recorded }
}

// The noise: how far one judge's two scores of the same page drift in round 0.
function noiseOf(T, all) {
  const r0 = all.get(0)
  if (!r0?.complete) return null
  let max = 0
  for (const s of Object.keys(r0.judges)) {
    const j = r0.judges[s]
    for (const k of [...T.criteria.map(c => c.key), 'overall']) max = Math.max(max, Math.abs((j.scores?.A?.[k] ?? 0) - (j.scores?.B?.[k] ?? 0)))
  }
  return Math.max(1, max)
}

// A round's verdict. Kept only if enough judges (the jury's majority) pick the
// new version, and no criterion falls by more than the noise for so many
// judges that the others could no longer form that majority (with two judges
// who must both agree: no score of either may fall). A tie is a loss.
function verdict(T, all, n) {
  const r = all.get(n)
  if (!r?.complete) return null
  const noise = noiseOf(T, all) ?? 1
  const { jury, votes, counts, valid, yes, blocking, falls } = outcome(T, r, noise)
  const reasons = [], notes = []
  for (const v of votes) if (!counts(v)) reasons.push(`judge ${v.seat} declared ${v.declared} but the platform recorded ${v.recorded}: the vote does not count`)
  if (n > 0) {
    for (const v of valid) if (v.pick !== 'new') notes.push(`judge ${v.seat} ${v.pick === 'kept' ? 'prefers the kept version' : 'sees no difference that matters'}`)
    if (yes < jury.majority) reasons.push(`${yes} of ${votes.length} judges prefer the new version: ${jury.majority} needed`)
    for (const [k, f] of Object.entries(falls)) {
      const say = f.map(v => `judge ${v.seat}: ${k} falls from ${v.kept[k]} to ${v.new[k]}`).join('; ')
      if (f.length >= blocking) reasons.push(`${say} (noise ${noise})`)
      else if (f.length) notes.push(`${say} (noise ${noise}; one judge alone does not block)`)
    }
    if (reasons.length) reasons.push(...notes.splice(0))
    if (!r.full) notes.push(`decided after ${votes.length} of ${jury.judges} judges: the others could not change the outcome`)
  }
  return { n, kept: n > 0 && !reasons.length, reasons, notes, votes, noise, jury }
}

// Where the climb stands at a view of the repository.
function state(T, view) {
  const all = rounds(view, T)
  const missingSeat = r => seatsOf(T, r.n).find(s => !isObj(r.judges[s]) || !isObj(r.metas[s]))
  const r0 = all.get(0)
  if (!r0?.complete) return { all, role: 'judge', round: 0, seat: r0 ? missingSeat(r0) : '1' }
  const last = Math.max(0, ...[...all.keys()].filter(n => n > 0 && all.get(n).shot))
  if (last && !all.get(last).complete) return { all, role: 'judge', round: last, seat: missingSeat(all.get(last)) }
  return { all, role: 'designer', round: last + 1 }
}

// The kept patch after the last decided round.
function expectedKept(T, all, n, view) {
  if (n <= 1) return patchOf(view, 'kept')
  const v = verdict(T, all, n - 1)
  return v?.kept ? patchOf(view, 'patch') : patchOf(view, 'kept')
}

/* ── The patch rules ── */

function cssErrors(T, css) {
  const errs = []
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const lines = src.split('\n').filter(l => l.trim()).length
  if (lines > T.css_max_lines) errs.push(`patch/style.css has ${lines} lines: ${T.css_max_lines} at most`)
  for (const [bad, why] of [['@import', '@import'], ['url(', 'url()'], ['expression(', 'expression()'], ['\\', 'backslash escapes'], ['<', 'the character <'], ['@font-face', '@font-face']])
    if (src.includes(bad)) errs.push(`patch/style.css: no ${why}`)
  const hooks = new Set(T.hooks), sections = new Set(T.sections), fonts = T.fonts.map(f => f.toLowerCase())
  const selectorOk = sel => {
    const s = sel.trim()
    if (!s.startsWith('[data-hc="')) return `"${s}" must start with a [data-hc="…"] hook`
    for (const m of s.matchAll(/\[data-hc="([^"]*)"\]/g)) if (!hooks.has(m[1])) return `"${m[1]}" is not a hook of the page`
    const rest = s.replace(/\[data-hc="[^"]*"\]/g, '')
    if (/[.#[\]"'&]/.test(rest)) return `"${s}" may use only hooks, element names, combinators and pseudo-classes (no class, id or other attribute)`
    return null
  }
  const declErrors = (sel, body) => {
    for (const d of body.split(';')) {
      const i = d.indexOf(':')
      if (i < 0) { if (d.trim()) errs.push(`patch/style.css: "${d.trim().slice(0, 40)}" is not a declaration`); continue }
      const prop = d.slice(0, i).trim().toLowerCase(), value = d.slice(i + 1).trim().toLowerCase().replace(/\s*!important$/, '')
      if (prop === 'font') errs.push('patch/style.css: use font-size, font-weight… rather than the font shorthand')
      if (prop === 'font-family') for (const f of value.split(',').map(x => x.trim().replace(/^["']|["']$/g, '')))
        if (!fonts.includes(f)) errs.push(`patch/style.css: the font "${f}" is not allowed (${T.fonts.join(', ')})`)
      const hides = (prop === 'display' && value === 'none') || (prop === 'visibility' && value === 'hidden') || (prop === 'opacity' && /^0(\.0*)?$/.test(value)) || (/^(max-)?height$/.test(prop) && /^0(px)?$/.test(value)) || (prop === 'content-visibility' && value === 'hidden')
      if (hides) for (const m of sel.matchAll(/\[data-hc="([^"]*)"\]/g)) if (sections.has(m[1]) && sel.trim() === `[data-hc="${m[1]}"]`) errs.push(`patch/style.css: the section "${m[1]}" may be restyled but not hidden`)
    }
  }
  // A tiny parser: rules, and @media / @supports / @keyframes around them.
  const walk = (text, depth) => {
    let i = 0
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i++
      if (i >= text.length) break
      const open = text.indexOf('{', i)
      if (open < 0) { errs.push('patch/style.css: text after the last rule'); return }
      const prelude = text.slice(i, open).trim()
      let d = 1, j = open + 1
      while (j < text.length && d) { if (text[j] === '{') d++; else if (text[j] === '}') d--; j++ }
      if (d) { errs.push('patch/style.css: a { is never closed'); return }
      const body = text.slice(open + 1, j - 1)
      if (prelude.startsWith('@')) {
        const at = prelude.match(/^@([a-z-]+)/)?.[1]
        if (at === 'media' || at === 'supports') { if (depth > 2) errs.push('patch/style.css: too deeply nested'); else walk(body, depth + 1) }
        else if (at !== 'keyframes') errs.push(`patch/style.css: @${at} is not allowed (only @media, @supports and @keyframes)`)
      } else {
        if (body.includes('{')) errs.push(`patch/style.css: no nested rules inside "${prelude.slice(0, 40)}"`)
        for (const sel of prelude.split(/,(?![^(]*\))/)) { const e = selectorOk(sel); if (e) errs.push(`patch/style.css: ${e}`) }
        declErrors(prelude, body)
      }
      i = j
    }
  }
  if (!errs.length) walk(src, 0)
  if (src.split('}').length !== src.split('{').length) errs.push('patch/style.css: the braces do not balance')
  return [...new Set(errs)]
}

function textErrors(T, raw) {
  if (raw == null || !raw.trim()) return []
  const t = parse(raw)
  if (!isObj(t)) return ['patch/text.json must be a JSON object: { "hook": "new text" }']
  const errs = []
  const allowed = new Set(T.text_hooks)
  for (const [k, v] of Object.entries(t)) {
    if (!allowed.has(k)) errs.push(`patch/text.json: "${k}" is not a text you may replace (${T.text_hooks.join(', ')})`)
    if (typeof v !== 'string' || !v.trim()) errs.push(`patch/text.json: "${k}" must be a non-empty string`)
    else if (v.length > T.text_max_chars) errs.push(`patch/text.json: "${k}" is ${v.length} characters: ${T.text_max_chars} at most`)
    else if (/[<>\n]/.test(v)) errs.push(`patch/text.json: "${k}" must be plain text on one line`)
  }
  return errs
}

/* ── The judge's file ── */

function judgeErrors(T, j, seat, path) {
  const errs = []
  if (!isObj(j)) return [`${path} is missing or is not valid JSON`]
  const keys = [...T.criteria.map(c => c.key), 'overall']
  const want = ['seat', 'model', 'scores', 'better', 'why', 'verdict', 'findings', 'regressions', 'strengths']
  for (const k of want) if (!(k in j)) errs.push(`${path}: "${k}" is missing`)
  for (const k of Object.keys(j)) if (!want.includes(k)) errs.push(`${path}: unknown key "${k}"`)
  if (String(j.seat) !== seat) errs.push(`${path}: "seat" must be ${seat}`)
  if (typeof j.model !== 'string' || !/^[a-z0-9][\w.:/-]{2,}$/i.test(j.model)) errs.push(`${path}: "model" must be the exact id of the model you run on`)
  for (const s of SIDES) for (const k of keys) {
    const v = j.scores?.[s]?.[k]
    if (!Number.isInteger(v) || v < 0 || v > 10) errs.push(`${path}: scores.${s}.${k} must be a whole number from 0 to 10`)
  }
  for (const k of keys) if (!['A', 'B', 'same'].includes(j.better?.[k])) errs.push(`${path}: better.${k} must be "A", "B" or "same"`)
  for (const k of ['why', 'verdict']) if (typeof j[k] !== 'string' || j[k].trim().length < 10) errs.push(`${path}: "${k}" must be a sentence`)
  if (!Array.isArray(j.findings)) errs.push(`${path}: "findings" must be a list`)
  else j.findings.forEach((f, i) => {
    if (!isObj(f)) { errs.push(`${path}: findings[${i}] must be an object`); return }
    if (!SIDES.includes(f.version)) errs.push(`${path}: findings[${i}].version must be "A" or "B"`)
    if (!T.criteria.some(c => c.key === f.criterion)) errs.push(`${path}: findings[${i}].criterion must be one of ${T.criteria.map(c => c.key).join(', ')}`)
    if (!SEVERITIES.includes(f.severity)) errs.push(`${path}: findings[${i}].severity must be high, medium or low`)
    for (const k of ['where', 'defect', 'fix']) if (typeof f[k] !== 'string' || !f[k].trim()) errs.push(`${path}: findings[${i}].${k} must be filled in`)
  })
  if (!Array.isArray(j.regressions)) errs.push(`${path}: "regressions" must be a list`)
  if (!Array.isArray(j.strengths) || j.strengths.length > 3) errs.push(`${path}: "strengths" must be a list of at most 3`)
  if (!errs.length) for (const s of SIDES) for (const c of T.criteria)
    if (j.scores[s][c.key] < 10 && !j.findings.some(f => f.version === s && f.criterion === c.key))
      errs.push(`${path}: ${s} scores ${j.scores[s][c.key]} on ${c.key}: a score below 10 needs a finding for ${s} and ${c.key}`)
  return errs
}

/* ── Checking a step ── */

function checkStep(T, base, before, after, S, changes) {
  const errors = [], warnings = []
  const n = S.round, dir = `jury/round-${n}`
  for (const p of changes.keys()) {
    if (PROTECTED.includes(p) || p.startsWith('fixtures/')) errors.push(`${p}: only the owner changes it`)
    const m = p.match(/^jury\/round-(\d+)\//)
    if (m && Number(m[1]) !== n) errors.push(`${p}: belongs to another round (this step is round ${n})`)
  }
  const allowed = S.role === 'designer'
    ? p => ['patch/style.css', 'patch/text.json', 'kept/style.css', 'kept/text.json', `${dir}/design-notes.md`].includes(p) || new RegExp(`^${dir}/shots/[a-z0-9-]+\\.(jpg|json)$`).test(p)
    : p => [`${dir}/judge-${S.seat}.json`, `${dir}/judge-${S.seat}.meta.json`, `${dir}/judge-${S.seat}.looks.json`].includes(p) || (n === 0 && S.seat === '1' && new RegExp(`^${dir}/shots/[a-z0-9-]+\\.(jpg|json)$`).test(p))
  for (const p of changes.keys()) if (!errors.some(e => e.startsWith(`${p}:`)) && !allowed(p))
    errors.push(`${p}: the ${S.role} of round ${n} may not change it`)

  const opensRound = S.role === 'designer' || (n === 0 && S.seat === '1')
  if (opensRound) {
    const manifest = parse(after.text(`${dir}/shots/manifest.json`))
    if (!isObj(manifest)) errors.push(`${dir}/shots/manifest.json is missing: take the captures with the command --todo gives`)
    else {
      if (manifest.round !== n) errors.push(`${dir}/shots/manifest.json is for round ${manifest.round}, not ${n}`)
      let bytes = 0
      const images = isObj(manifest.images) ? manifest.images : {}
      for (const vp of T.viewports) for (const side of ['kept', 'new']) for (const view of ['fold', '1'])
        if (!(`${side}-${vp.name}-${view}.jpg` in images)) errors.push(`${dir}/shots/manifest.json has no ${side}-${vp.name}-${view}.jpg: take the captures with the command --todo gives`)
      for (const [name, hash] of Object.entries(images)) {
        const b = after.bytes(`${dir}/shots/${name}`)
        if (!b) { errors.push(`${dir}/shots/${name} is missing`); continue }
        bytes += b.length
        if (sha256(b) !== hash) errors.push(`${dir}/shots/${name} is not the picture the capture script took`)
      }
      for (const p of after.files) if (p.startsWith(`${dir}/shots/`) && p.endsWith('.jpg') && !(p.slice(dir.length + 7) in images)) errors.push(`${p} is not one of the captures`)
      if (bytes > T.shots_max_bytes) errors.push(`the pictures weigh ${bytes} bytes: ${T.shots_max_bytes} at most`)
      if (manifest.patch?.kept !== patchOf(after, 'kept').hash || manifest.patch?.new !== patchOf(after, 'patch').hash)
        errors.push('the captures were not taken from the patches you are sending: take them again after your last edit')
    }
  }

  if (S.role === 'designer') {
    const want = expectedKept(T, S.all, n, before)
    const kept = patchOf(after, 'kept'), cand = patchOf(after, 'patch')
    if (!samePatch(kept, want)) errors.push(n > 1 && verdict(T, S.all, n - 1)?.kept
      ? `kept/ must be exactly the patch round ${n - 1} kept (copy patch/ into kept/ first)`
      : 'kept/ must not change: the last round was not kept')
    if (samePatch(kept, cand)) errors.push('patch/ is the same as kept/: change the design')
    errors.push(...cssErrors(T, cand.css), ...textErrors(T, after.text('patch/text.json')))
    const notes = after.text(`${dir}/design-notes.md`)
    if (!notes?.trim()) warnings.push(`${dir}/design-notes.md is empty: say in a few lines what you changed and why`)
    else if (notes.trim().split(/\s+/).length > 120) errors.push(`${dir}/design-notes.md has ${notes.trim().split(/\s+/).length} words: 120 at most`)
  } else {
    for (const d of ['kept', 'patch']) if (!samePatch(patchOf(before, d), patchOf(after, d))) errors.push(`${d}/: a judge does not change the design`)
    const path = `${dir}/judge-${S.seat}.json`, mpath = `${dir}/judge-${S.seat}.meta.json`
    const j = parse(after.text(path)), meta = parse(after.text(mpath))
    if (!isObj(meta) || !['kept', 'new'].includes(meta.mapping?.A) || meta.mapping?.A === meta.mapping?.B || meta.seat !== Number(S.seat) || meta.round !== n)
      errors.push(`${mpath} is missing or wrong: run the capture command --todo gives, as a judge`)
    else for (const [name, d] of Object.entries(meta.match || {})) if (d > MATCH) warnings.push(`your capture ${name} differs from the committed one by ${(d * 100).toFixed(2)}%`)
    errors.push(...judgeErrors(T, j, S.seat, path))
    const looksRaw = after.text(`${dir}/judge-${S.seat}.looks.json`)
    if (looksRaw != null) {
      const looks = parse(looksRaw)
      if (!Array.isArray(looks) || looks.length > 12 || looks.some(l => !isObj(l) || !SIDES.includes(l.version))) errors.push(`${dir}/judge-${S.seat}.looks.json was not written by the capture script`)
    }
    if (isObj(j) && typeof j.model === 'string') {
      const designer = n > 0 ? modelOf(`${dir}/shots/manifest.json`) : null
      if (designer && sameModel(designer, j.model)) errors.push(`${path}: the designer of round ${n} (${designer}) cannot judge its own work`)
      for (const s of Object.keys(S.all.get(n)?.judges || {})) if (s !== S.seat && sameModel(S.all.get(n).judges[s]?.model, j.model)) errors.push(`${path}: ${j.model} already judged round ${n} as judge ${s}`)
    }
  }
  return { errors: [...new Set(errors)], warnings }
}

/* ── --todo ── */

function rolesText(role) {
  const text = docText('ROLES.md')
  if (!text) return `ROLES.md could not be read${PIN ? ` from the pinned commit ${PIN.slice(0, 12)}` : ''}. Say so in your changelog.`
  return mdSections(text, h => h === 'Every role' || h.toLowerCase() === role)
}

function todo(T, before, S) {
  const L = [], p = (...x) => L.push(...x)
  const shoot = `--pin ${PIN || '<pin>'} --round ${S.round} --role ${S.role}${S.role === 'judge' ? ` --seat ${S.seat}` : ''}${S.round === 0 && S.seat === '1' ? ' --commit-shots' : ''}`
  p(`Design Hillclimb · check ${VERSION} · ${T.name}`,
    S.role === 'designer' ? `This step: the DESIGNER of round ${S.round}.` : `This step: JUDGE ${S.seat} of round ${S.round}${S.round === 0 ? ' (the starting point)' : ''}.`,
    `Your changelog, exactly: Round ${S.round}: ${S.role === 'designer' ? 'design' : `judged (${S.seat})`}`, '')
  const noise = noiseOf(T, S.all)
  if (S.role === 'designer') {
    const prev = S.round > 1 ? verdict(T, S.all, S.round - 1) : null
    if (S.round === 1) p('Start: kept/ is the page as it is (an empty patch). Write your design in patch/.')
    else if (prev?.kept) p(`Round ${S.round - 1} was KEPT. First copy patch/style.css and patch/text.json into kept/, then change patch/.`)
    else p(`Round ${S.round - 1} was NOT kept (${prev?.reasons.join('; ')}). First copy kept/style.css and kept/text.json into patch/, then try a different change.`)
    const lost = [...S.all.keys()].filter(n => n > 0 && n < S.round).sort((a, b) => b - a)
    let streak = 0
    for (const n of lost) { if (verdict(T, S.all, n)?.kept) break; streak++ }
    if (streak >= 2) p(`${streak} rounds in a row were not kept: change your approach, do not retry the same idea.`)
    const J = juryOf(T, S.round)
    p((J.majority === J.judges ? `This round has ${J.judges} judges: your version is kept only if all of them prefer it and no score falls by more than the noise.` : `This round has ${J.judges} judges: your version is kept if at least ${J.majority} of them prefer it, and no criterion falls by more than the noise for ${J.judges - J.majority + 1} of them or more.`) + (J.early ? ' The round stops as soon as the next judges could not change the outcome.' : ''))
    if (S.round > T.rounds_budget) p(`The climb has used its budget of ${T.rounds_budget} rounds: continue only if the owner's instruction says so.`)
    const last = verdict(T, S.all, S.round - 1)
    if (last) {
      p('', `What the judges found on the version you start from (round ${S.round - 1}):`)
      const side = last.kept || S.round - 1 === 0 ? 'new' : 'kept'
      for (const v of last.votes) {
        const letter = side === 'new' ? v.newL : v.keptL
        p(`  Judge ${v.seat}: overall ${v[side].overall}/10 · ${v.verdict}`)
        for (const f of v.findings.filter(f => f.version === letter).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)).slice(0, 8))
          p(`    - [${f.severity}] ${f.criterion} · ${String(f.where).replace(/^\s*[AB]\//, '')}: ${f.defect} → ${f.fix}`)
      }
      const done = last.votes.every(v => v[side].overall >= 9 && !v.findings.some(f => f.version === (side === 'new' ? v.newL : v.keptL) && f.severity === 'high'))
      if (done) p('', 'Every judge scores this version 9 or more with no serious defect: the climb is finished. Continue only if the owner\'s instruction says so.')
    }
    p('', 'Hooks you may style ([data-hc="…"]):', `  ${T.hooks.join(', ')}`,
      'Texts you may replace in patch/text.json:', `  ${T.text_hooks.join(', ')}`,
      'The sections hero, community, how, demo, features, trust and cta sit in one <main> inside [data-hc="page"]: to reorder them, make it a column with [data-hc="page"] > main { display: flex; flex-direction: column } and give sections an order. The navigation and the footer stay outside it.',
      `Fonts allowed: ${T.fonts.join(', ')}. At most ${T.css_max_lines} lines of CSS; no @import, url(), @font-face; sections may be restyled, never hidden.`,
      '', `When your patch is ready, take the captures (the brief's capture command, followed by): ${shoot}`,
      `Then open the pictures in jury/round-${S.round}/shots/ (each view's first screen, -fold, then the page in slices, -1, -2…) and look at both versions. Write jury/round-${S.round}/design-notes.md (120 words at most).`)
  } else {
    p(`Take the captures (the brief's capture command, followed by): ${shoot}`,
      `It prints the folder to judge from. To look closer at one version, run the same command again followed by --look A or --look B and one of: --width <px> (the whole page at another width), --zoom <hook> (one element up close), --hover <hook> (an element under the mouse), --tab <n> (where keyboard focus is after n Tab presses). Add :2, :3… to a hook for its second, third… occurrence. Twelve looks at most.`,
      `Then write jury/round-${S.round}/judge-${S.seat}.json in the shape its brief.md gives, with "seat": ${S.seat} and "model": the exact id of the model you are running on.`)
    if (S.round > 0) p(`You are one of ${juryOf(T, S.round).judges} judges of this round. You may not judge a round you designed, nor be the same model as another judge.`)
  }
  if (noise != null) p('', `Noise measured in round 0: ${noise} point${noise === 1 ? '' : 's'}.`)
  p('', rolesText(S.role === 'designer' ? 'designer' : 'judge'), '', `Before you finish: ${CMD} must print OK. It compares your files with the commit your step started from.`)
  console.log(L.join('\n'))
}

/* ── --tally and the report ── */

function tallyLines(T, S) {
  const L = []
  const noise = noiseOf(T, S.all)
  L.push(`Noise: ${noise ?? 'not measured yet'}`)
  for (const n of [...S.all.keys()].sort((a, b) => a - b)) {
    const v = verdict(T, S.all, n)
    if (!v) { L.push(`Round ${n}: in progress`); continue }
    const designer = n > 0 ? modelOf(`jury/round-${n}/shots/manifest.json`) : null
    L.push(`Round ${n}${designer ? ` · designer ${designer}` : ''}: ${n === 0 ? 'starting point' : v.kept ? 'KEPT' : 'not kept'}`)
    for (const x of v.votes) L.push(`  judge ${x.seat} (${x.declared}): prefers ${x.pick} · overall kept ${x.kept.overall} → new ${x.new.overall} · ${x.verdict}`)
    for (const r of v.reasons) L.push(`  - ${r}`)
    for (const r of v.notes || []) L.push(`  · ${r}`)
  }
  return L
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
function writeReport(T, view, S) {
  const noise = noiseOf(T, S.all)
  const ns = [...S.all.keys()].sort((a, b) => b - a)
  const latest = ns.find(n => S.all.get(n).shot)
  const img = (n, name) => { const b = view.bytes(`jury/round-${n}/shots/${name}.jpg`); return b ? `<img alt="${esc(name)}" src="data:image/jpeg;base64,${b.toString('base64')}">` : '<p>(missing)</p>' }
  const roundHtml = n => {
    const v = verdict(T, S.all, n), r = S.all.get(n)
    const designer = n > 0 ? modelOf(`jury/round-${n}/shots/manifest.json`) : null
    const head = `<h2>Round ${n}${n === 0 ? ' · starting point' : ''}${designer ? ` · designer ${esc(designer)}` : ''} <span class="${v ? (v.kept ? 'ok' : n ? 'no' : 'zero') : 'wip'}">${v ? (n === 0 ? 'measured' : v.kept ? 'kept' : 'not kept') : 'in progress'}</span></h2>`
    const votes = v ? v.votes : Object.keys(r.judges).filter(s => isObj(r.metas[s]) && isObj(r.judges[s])).map(s => vote(T, r, s))
    const rows = votes.map(x => `<tr><td>Judge ${x.seat}<br><small>${esc(x.declared)}</small></td><td>${esc(x.pick)}</td>${x.keys.map(k => `<td>${esc(x.kept[k])} → ${esc(x.new[k])}</td>`).join('')}<td>${esc(x.verdict)}</td></tr>`).join('')
    const table = votes.length ? `<div class="scroll"><table><tr><th>Judge</th><th>Prefers</th>${[...T.criteria.map(c => c.name), 'Overall'].map(h => `<th>${esc(h)}</th>`).join('')}<th>Verdict</th></tr>${rows}</table></div>` : ''
    const reasons = v && (v.reasons.length || v.notes?.length) ? `<ul>${[...v.reasons, ...(v.notes || [])].map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''
    const notes = view.text(`jury/round-${n}/design-notes.md`)
    // Only the first screens: the report is stored for every step. The whole
    // pages are in the repository, in jury/round-<n>/shots/.
    const pics = n === latest && r.shot ? `<div class="pics">${T.viewports.map(vp => `<figure>${img(n, `kept-${vp.name}-fold`)}<figcaption>Kept · ${esc(vp.name)}, first screen</figcaption></figure><figure>${img(n, `new-${vp.name}-fold`)}<figcaption>${n === 0 ? 'Same page' : 'New'} · ${esc(vp.name)}, first screen</figcaption></figure>`).join('')}</div><p class="notes">The whole pages are in the repository, in jury/round-${n}/shots/.</p>` : ''
    return `<section>${head}${notes ? `<p class="notes">${esc(notes.trim())}</p>` : ''}${table}${reasons}${pics}</section>`
  }
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design Hillclimb · ${esc(T.name)}</title><style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#111827;background:#F2F2F5}main{max-width:1200px;margin:0 auto;padding:24px 16px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:0 0 10px}section{background:#fff;border-radius:12px;padding:18px;margin:16px 0}
span{font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;vertical-align:middle}.ok{background:#CCFBF1;color:#0F766E}.no{background:#FEE2E2;color:#B91C1C}.zero,.wip{background:#E5E7EB;color:#374151}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #e5e7eb;padding:6px;text-align:left;vertical-align:top}
.pics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px;align-items:start}figure{margin:0}img{width:100%;border:1px solid #e5e7eb;border-radius:6px}figcaption{font-size:13px;color:#616B7A}.notes{color:#374151;white-space:pre-wrap}small{color:#616B7A}
</style></head><body><main><h1>Design Hillclimb · ${esc(T.name)}</h1><p>Next step: ${S.role === 'designer' ? `the designer of round ${S.round}` : `judge ${S.seat} of round ${S.round}`} · noise ${noise ?? 'not measured yet'} · check ${VERSION}</p>${ns.map(roundHtml).join('')}</main></body></html>\n`
  try { mkdirSync(join(ROOT, '_site'), { recursive: true }); writeFileSync(join(ROOT, '_site', 'index.html'), html) } catch {}
}

/* ── Main ── */

function main() {
  if (!ROOT) { console.log('FAIL · not inside a git repository'); process.exitCode = 1; return }
  const T = parse(docText('target.json'))
  if (!isObj(T)) { console.log(`FAIL · target.json could not be read${PIN ? ` from the pinned commit ${PIN.slice(0, 12)}` : ''}`); process.exitCode = 1; return }
  const base = stepBase()
  if (!base) { console.log('FAIL · cannot tell which commit this step started from'); process.exitCode = 1; return }
  const before = viewAt(base), after = viewTree()
  const S = state(T, before)
  if (process.argv.includes('--todo')) { todo(T, before, S); return }
  if (process.argv.includes('--tally')) { console.log(tallyLines(T, state(T, after)).join('\n')); return }
  const changes = stepChanges(base)
  writeReport(T, after, state(T, after))
  const who = S.role === 'designer' ? `designer of round ${S.round}` : `judge ${S.seat} of round ${S.round}`
  if (!changes.size) { console.log(`OK · nothing has changed yet (check ${VERSION}). Next step: the ${who}. Run ${CMD} --todo for the worklist.`); return }
  const { errors, warnings } = checkStep(T, base, before, after, S, changes)
  for (const w of warnings) console.log(`warning · ${w}`)
  if (!errors.length) { console.log(`OK · the ${who} follows the rules (check ${VERSION}).`); return }
  console.log(`FAIL · the ${who} breaks ${plural(errors.length, 'rule')} (check ${VERSION}). Fix them, then run ${CMD} again:`)
  for (const e of errors.slice(0, 40)) console.log(`- ${e}`)
  process.exitCode = 1
}

main()
