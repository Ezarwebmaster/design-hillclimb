#!/usr/bin/env node
// Design Hillclimb · the check of a step (check 2.0.0, season 2: a version
// of the page is a whole static HTML file, kept/index.html and patch/index.html).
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

const VERSION = '2.0.0'
const RELAY_EMAIL = 'relay@llmtimemachine.com' // committer of every step the platform replays or pushes
const MATCH = 0.003 // the share of pixels a judge's captures may differ from the committed ones
const SIDES = ['A', 'B']
const SEVERITIES = ['high', 'medium', 'low']
const PROTECTED = ['target.json', 'BRIEF.md', 'ROLES.md', 'CONTENT.md', 'check.mjs', 'shoot.mjs', 'README.md', '.gitignore']
const PROTECTED_DIRS = ['assets/', 'tools/', 'tests/']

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
function docBytes(name) {
  if (PIN) { if (!/^[0-9a-f]{7,40}$/.test(PIN)) return null; try { return execFileSync('git', ['show', `${PIN}:${name}`], { cwd: ROOT, maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return null } }
  const p = ROOT && join(ROOT, name)
  return p && existsSync(p) ? readFileSync(p) : null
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

// A version of the page as the capture script hashes it.
function patchOf(view, dir) {
  const html = view.text(`${dir}/index.html`) ?? ''
  return { html, hash: sha256(html) }
}
const samePatch = (a, b) => a.html === b.html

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
  return { judges: j.judges, majority: j.majority ?? j.judges, early: !!j.early, maxFall: Number.isInteger(j.max_fall) ? j.max_fall : 0 }
}
// A round's kind: "redesign" (a new design of the whole page) or "polish"
// (fix what the judges found on the kept one), from target.json "phases".
function phaseOf(T, n) {
  const steps = Array.isArray(T.phases) && T.phases.length ? T.phases : [{ from_round: 1, kind: 'polish' }]
  return (steps.filter(x => x.from_round <= n).sort((a, b) => b.from_round - a.from_round)[0] || steps[0]).kind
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
  const limit = Math.max(noise, jury.maxFall)
  const falls = Object.fromEntries((votes[0]?.keys || []).map(k => [k, valid.filter(v => v.kept[k] - v.new[k] > limit)]))
  const blocked = Object.values(falls).some(f => f.length >= blocking)
  const won = yes >= jury.majority && Object.values(falls).every(f => f.length + left < blocking)
  const lost = blocked || yes + left < jury.majority
  return { jury, votes, counts, valid, left, yes, blocking, falls, limit, decided: won || lost }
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
  if (Number.isInteger(T.noise)) return T.noise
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
  const { jury, votes, counts, valid, yes, blocking, falls, limit } = outcome(T, r, noise)
  const reasons = [], notes = []
  for (const v of votes) if (!counts(v)) reasons.push(`judge ${v.seat} declared ${v.declared} but the platform recorded ${v.recorded}: the vote does not count`)
  if (n > 0) {
    for (const v of valid) if (v.pick !== 'new') notes.push(`judge ${v.seat} ${v.pick === 'kept' ? 'prefers the kept version' : 'sees no difference that matters'}`)
    if (yes < jury.majority) reasons.push(`${yes} of ${votes.length} judges prefer the new version: ${jury.majority} needed`)
    for (const [k, f] of Object.entries(falls)) {
      const say = f.map(v => `judge ${v.seat}: ${k} falls from ${v.kept[k]} to ${v.new[k]}`).join('; ')
      if (f.length >= blocking) reasons.push(`${say} (a fall of more than ${limit} blocks)`)
      else if (f.length) notes.push(`${say} (a fall of more than ${limit}; too few judges to block)`)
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
  if (!Number.isInteger(T.noise) && !r0?.complete) return { all, role: 'judge', round: 0, seat: r0 ? missingSeat(r0) : '1' }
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

/* ── The page rules ── */

// What a version may hold: one static HTML page that loads nothing but the
// climb's own files. The capture script checks the rendered page against the
// contract (headline, navigation, parts); these are the rules a text search
// can see.
function htmlErrors(T, html) {
  const errs = []
  const bytes = Buffer.byteLength(html, 'utf8')
  if (!html.trim()) return ['patch/index.html is missing or empty: write your version of the page there']
  if (bytes > T.html_max_bytes) errs.push(`patch/index.html weighs ${bytes} bytes: ${T.html_max_bytes} at most`)
  if (!/^\s*<!doctype html>/i.test(html)) errs.push('patch/index.html must start with <!DOCTYPE html>')
  const rules = [
    [/<script\b/i, 'no <script>: the page is rendered with JavaScript off'],
    [/<(iframe|object|embed|base|frame)\b/i, 'no <iframe>, <object>, <embed>, <frame> or <base>'],
    [/<meta\b[^>]*http-equiv/i, 'no <meta http-equiv>'],
    [/<[a-z][^>]*\son[a-z]+\s*=/i, 'no event attributes (onclick, onload…)'],
    [/javascript:/i, 'no javascript: addresses'],
    [/@import\b/i, 'no @import: link ../assets/fonts.css, put the rest in <style>'],
    [/<link\b(?![^>]*href=["']?\.\.\/assets\/fonts\.css["']?[\s>/])[^>]*>/i, 'the only <link> allowed is <link rel="stylesheet" href="../assets/fonts.css">'],
    [/\b(src|srcset|poster|data|xlink:href)\s*=\s*["']?\s*(https?:)?\/\//i, 'pictures and other files load only from ../assets/ or as data: (nothing from the web)'],
    [/url\(\s*["']?\s*(https?:)?\/\//i, 'url() loads only from ../assets/ or data: (nothing from the web)'],
    [/@font-face\b/i, 'no @font-face: the fonts of ../assets/fonts.css are the ones you can use'],
  ]
  for (const [re, why] of rules) if (re.test(html)) errs.push(`patch/index.html: ${why}`)
  return errs
}

// A designer's direction: the first line of its notes ("Direction: …").
function directionOf(view, n) {
  const notes = view.text(`jury/round-${n}/design-notes.md`)
  const line = notes?.split('\n').map(l => l.trim()).find(l => /^\**direction\**\s*:/i.test(l))
  return line ? line.replace(/^\**direction\**\s*:\s*/i, '').replace(/\*+$/, '').trim().slice(0, 160) : null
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
    if (PROTECTED.includes(p) || PROTECTED_DIRS.some(d => p.startsWith(d))) errors.push(`${p}: only the owner changes it`)
    const m = p.match(/^jury\/round-(\d+)\//)
    if (m && Number(m[1]) !== n) errors.push(`${p}: belongs to another round (this step is round ${n})`)
  }
  const allowed = S.role === 'designer'
    ? p => ['patch/index.html', 'kept/index.html', `${dir}/design-notes.md`].includes(p) || new RegExp(`^${dir}/shots/[a-z0-9-]+\\.(jpg|json)$`).test(p)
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
      if (manifest.page?.kept !== patchOf(after, 'kept').hash || manifest.page?.new !== patchOf(after, 'patch').hash)
        errors.push('the captures were not taken from the pages you are sending: take them again after your last edit')
      else if (!Array.isArray(manifest.contract)) errors.push(`${dir}/shots/manifest.json was not written by the capture script of this season: take the captures with the command --todo gives`)
      else for (const c of manifest.contract) errors.push(`the page breaks its contract: ${c}`)
    }
  }

  if (S.role === 'designer') {
    const want = expectedKept(T, S.all, n, before)
    const kept = patchOf(after, 'kept'), cand = patchOf(after, 'patch')
    if (!samePatch(kept, want)) errors.push(n > 1 && verdict(T, S.all, n - 1)?.kept
      ? `kept/index.html must be exactly the page round ${n - 1} kept (copy patch/index.html into kept/index.html first)`
      : 'kept/index.html must not change: the last round was not kept')
    if (samePatch(kept, cand)) errors.push('patch/index.html is the same as kept/index.html: make your design')
    errors.push(...htmlErrors(T, cand.html))
    const notes = after.text(`${dir}/design-notes.md`)
    if (!notes?.trim()) errors.push(`${dir}/design-notes.md is missing: its first line is "Direction: <your idea in a few words>", then what you made and why`)
    else if (!directionOf(after, n)) errors.push(`${dir}/design-notes.md must start with one line "Direction: <your idea in a few words>"`)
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
    const phase = phaseOf(T, S.round)
    if (S.round === 1) p('Start: kept/index.html is the page in use, frozen from the live site. Write your version of the whole page in patch/index.html.')
    else if (prev?.kept) p(`Round ${S.round - 1} was KEPT. First copy patch/index.html into kept/index.html: it is now the page in use. Then write your version in patch/index.html.`)
    else p(`Round ${S.round - 1} was NOT kept (${prev?.reasons.join('; ')}). kept/index.html stays the page in use; patch/index.html still holds the proposal that lost: replace it with yours.`)
    const J = juryOf(T, S.round)
    const limit = Math.max(noise ?? 1, J.maxFall)
    p((J.majority === J.judges ? `This round has ${J.judges} judges: your version is kept only if all of them prefer it` : `This round has ${J.judges} judges: your version is kept if at least ${J.majority} of them prefer it`) + `, and no criterion falls by more than ${limit} point${limit === 1 ? '' : 's'} for ${J.judges - J.majority + 1} of them or more.` + (J.early ? ' The round stops as soon as the next judges could not change the outcome.' : ''))
    if (S.round > T.rounds_budget) p(`The climb has used its budget of ${T.rounds_budget} rounds: continue only if the owner's instruction says so.`)
    p('')
    if (phase === 'redesign') {
      p(`This is a REDESIGN round. Propose a new design of the whole page, not a correction of the one in use: a strong visual idea of your own, carried through every section, on desktop and on phone. The jury rewards a page that looks made in late 2026 by a strong design team (the Distinction criterion) as long as it stays clear and credible. Writing patch/index.html from scratch is usually best: CONTENT.md has every text, link and number the page needs, and lists the fonts and pictures under ../assets/.`)
      const tried = [...S.all.keys()].filter(n => n > 0 && n < S.round && S.all.get(n).shot).sort((a, b) => a - b)
      if (tried.length) {
        p('', 'Directions already tried (do not repeat one that lost; build on or beat one that was kept):')
        for (const n of tried) {
          const v = verdict(T, S.all, n)
          p(`  Round ${n} · ${modelOf(`jury/round-${n}/shots/manifest.json`) || 'unknown model'} · ${v ? (v.kept ? 'KEPT' : 'not kept') : 'undecided'}: ${directionOf(before, n) || '(no direction line)'}`)
        }
      }
    } else {
      p('This is a POLISH round. Keep the design in use and fix what the judges found on it, the most serious first. One coherent pass, not a new direction.')
      const lost = [...S.all.keys()].filter(n => n > 0 && n < S.round).sort((a, b) => b - a)
      let streak = 0
      for (const n of lost) { if (verdict(T, S.all, n)?.kept) break; streak++ }
      if (streak >= 2) p(`${streak} rounds in a row were not kept: change your approach, do not retry the same idea.`)
    }
    const last = verdict(T, S.all, S.round - 1)
    if (last && S.round > 1) {
      const side = last.kept ? 'new' : 'kept'
      p('', phase === 'redesign'
        ? `What the judges disliked on the page in use (round ${S.round - 1}), for you to avoid, not a to-do list:`
        : `What the judges found on the page in use (round ${S.round - 1}):`)
      for (const v of last.votes) {
        const letter = side === 'new' ? v.newL : v.keptL
        p(`  Judge ${v.seat}: overall ${v[side].overall}/10 · ${v.verdict}`)
        for (const f of v.findings.filter(f => f.version === letter).sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)).slice(0, phase === 'redesign' ? 4 : 8))
          p(`    - [${f.severity}] ${f.criterion} · ${String(f.where).replace(/^\s*[AB]\//, '')}: ${f.defect}${phase === 'redesign' ? '' : ` → ${f.fix}`}`)
      }
      const done = phase === 'polish' && last.votes.every(v => v[side].overall >= 9 && !v.findings.some(f => f.version === (side === 'new' ? v.newL : v.keptL) && f.severity === 'high'))
      if (done) p('', 'Every judge scores this version 9 or more with no serious defect: the climb is finished. Continue only if the owner\'s instruction says so.')
    }
    const C = T.contract || {}
    p('', 'The page\'s contract (the capture script checks it and the check refuses a page that breaks it):',
      `  - The element with data-hc="hero-title" reads exactly: ${C.headline}`,
      `  - The element with data-hc="nav" holds a link or button for each of: ${(C.nav || []).join(', ')}.`,
      `  - The page still says: ${(C.texts || []).map(t => `"${t}"`).join(', ')}.`,
      `  - These data-hc parts exist (at least that many), so the judges can look closer at them: ${Object.entries(C.hooks || {}).map(([h, n]) => (n > 1 ? `${h} ×${n}` : h)).join(', ')}.`,
      `  - One static file, patch/index.html, starting with <!DOCTYPE html>, ${Math.round(T.html_max_bytes / 1000)} KB at most. No JavaScript (it is off), no <iframe>, nothing from the web: link ../assets/fonts.css for fonts and use ../assets/img/ or inline SVG for pictures.`,
      '', `When your page is ready, take the captures (the brief's capture command, followed by): ${shoot}`,
      `It reports any break of the contract. Then open the pictures in jury/round-${S.round}/shots/ (each view's first screen, -fold, then the page in slices, -1, -2…), look at both versions, and fix and capture again until yours is right. Write jury/round-${S.round}/design-notes.md: first line "Direction: <your idea in a few words>", then what you made and why (120 words at most).`)
  } else {
    p(`Take the captures (the brief's capture command, followed by): ${shoot}`,
      `It prints the folder to judge from. To look closer at one version, run the same command again followed by --look A or --look B and one of: --width <px> (the whole page at another width), --zoom <part> (one element up close), --hover <part> (an element under the mouse), --tab <n> (where keyboard focus is after n Tab presses), where a part is one of ${Object.keys(T.contract?.hooks || {}).join(', ')}. Add :2, :3… to a part for its second, third… occurrence. Twelve looks at most.`,
      `Then write jury/round-${S.round}/judge-${S.seat}.json in the shape its brief.md gives, with "seat": ${S.seat} and "model": the exact id of the model you are running on.`)
    if (S.round > 0) p(`You are one of ${juryOf(T, S.round).judges} judges of this round. You may not judge a round you designed, nor be the same model as another judge.`)
  }
  if (noise != null && !Number.isInteger(T.noise)) p('', `Noise measured in round 0: ${noise} point${noise === 1 ? '' : 's'}.`)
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

// A version of the page made self-contained for the report: the fonts it names
// and the pictures it uses, inlined as data: addresses.
const MIME = { woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }
function selfContained(html) {
  const dataUrl = path => { const b = docBytes(path); return b ? `data:${MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream'};base64,${b.toString('base64')}` : null }
  const fontsCss = docText('assets/fonts.css') || ''
  const low = html.toLowerCase()
  const faces = (fontsCss.match(/@font-face\s*{[^}]*}/g) || []).filter(f => low.includes((f.match(/font-family:\s*'([^']+)'/)?.[1] || '\u0000').toLowerCase()))
    .map(f => f.replace(/url\(fonts\/([^)]+)\)/, (m, file) => `url(${dataUrl(`assets/fonts/${file}`) || ''})`))
  return html.replace(/<link\b[^>]*href=["']?\.\.\/assets\/fonts\.css["']?[^>]*>/i, `<style>${faces.join('\n')}</style>`)
    .replace(/\.\.\/assets\/(img\/[a-z0-9._-]+)/gi, (m, p) => dataUrl(`assets/${p}`) || m)
}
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
    const page = n === latest && r.shot && n > 0 ? view.text('patch/index.html') : null
    const live = page ? `<h3>The new version, live (scroll inside the frame)</h3><iframe sandbox="" title="New version" srcdoc="${esc(selfContained(page))}"></iframe>` : ''
    const pics = n === latest && r.shot ? `<div class="pics">${T.viewports.map(vp => `<figure>${img(n, `kept-${vp.name}-fold`)}<figcaption>Kept · ${esc(vp.name)}, first screen</figcaption></figure><figure>${img(n, `new-${vp.name}-fold`)}<figcaption>${n === 0 ? 'Same page' : 'New'} · ${esc(vp.name)}, first screen</figcaption></figure>`).join('')}</div><p class="notes">The whole pages are in the repository, in jury/round-${n}/shots/.</p>` : ''
    return `<section>${head}${notes ? `<p class="notes">${esc(notes.trim())}</p>` : ''}${table}${reasons}${pics}${live}</section>`
  }
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design Hillclimb · ${esc(T.name)}</title><style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#111827;background:#F2F2F5}main{max-width:1200px;margin:0 auto;padding:24px 16px}
h1{font-size:26px;margin:0 0 4px}h2{font-size:19px;margin:0 0 10px}section{background:#fff;border-radius:12px;padding:18px;margin:16px 0}
span{font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;vertical-align:middle}.ok{background:#CCFBF1;color:#0F766E}.no{background:#FEE2E2;color:#B91C1C}.zero,.wip{background:#E5E7EB;color:#374151}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #e5e7eb;padding:6px;text-align:left;vertical-align:top}
iframe{width:100%;height:80vh;border:1px solid #e5e7eb;border-radius:6px;background:#fff}h3{font-size:16px;margin:16px 0 8px}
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
