#!/usr/bin/env node
// Design Hillclimb · the capture script (shoot 2.0.0).
//
// A Relay step never runs the copy in its own tree: `bash ../check.sh --todo`
// prints the exact command, which reads this file from the commit the capsule
// pins. A version of the page is one static HTML file (kept/index.html, the
// version in use, and patch/index.html, the candidate). The script renders it
// in Chrome with JavaScript off and no network: only the page itself and the
// climb's own files (assets/, read from the pinned commit) load, so two
// captures of the same version are the same picture.
//
//   node shoot.mjs --repo <repo> --url <url> --pin <sha> --round <n> --role designer
//       captures the kept version and the candidate, checks the candidate keeps
//       the page's contract, writes jury/round-<n>/shots/
//   node shoot.mjs ... --role judge --seat <k>
//       captures both again, checks they match the committed shots, and lays
//       them out as A and B, in random order, in ./eval-round-<n>-seat-<k>/
//   node shoot.mjs ... --role judge --seat <k> --look A|B [--width <px>] [--zoom <hook>] [--hover <hook>] [--tab <n>]
//       a judge looks closer at one version: another width, one element up
//       close, the hover state of an element, or where keyboard focus lands;
//       the pictures go to ./eval-round-<n>-seat-<k>/looks/
//   node shoot.mjs --repo <repo> --url <url> --stable      (maintainers only)
//       captures the kept version twice and reports whether the pictures match
//
// --url is the page the climb is about (target.json); it is never opened.
// Every view: the first screen (what a visitor sees before scrolling), then the
// whole page in slices of two screens, each small enough to stay readable once
// a model's image reader scales it down.
//
// Needs playwright-core (the version the brief pins) and an installed Chrome.

import { execFileSync } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const VERSION = '2.0.0'
const args = process.argv.slice(2)
const flag = name => args.includes(`--${name}`)
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const die = (msg, code = 1) => { console.log(`SHOOT FAILED · ${msg}`); process.exit(code) }

const REPO = resolve(opt('repo') || '.')
const PIN = (opt('pin') || '').trim()
if (PIN && !/^[0-9a-f]{40}$/.test(PIN)) die('--pin must be a full commit sha')
const git = (a, enc = 'utf8') => execFileSync('git', ['-C', REPO, ...a], { encoding: enc, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })

// The rules and the climb's files come from the pinned commit; the versions
// of the page come from the working tree.
function pinnedBytes(path) {
  if (PIN) { try { return git(['show', `${PIN}:${path}`], 'buffer') } catch { return null } }
  const p = join(REPO, path)
  return existsSync(p) ? readFileSync(p) : null
}
const pinned = path => pinnedBytes(path)?.toString('utf8') ?? null
const tree = path => { const p = join(REPO, path); return existsSync(p) ? readFileSync(p, 'utf8') : null }
const sha256 = b => createHash('sha256').update(b).digest('hex')

const target = JSON.parse(pinned('target.json') || 'null') || die('target.json could not be read')
if (opt('url') !== target.url) die(`--url must be the page of target.json (${target.url})`)

function readVersion(dir) {
  const html = tree(`${dir}/index.html`)
  if (html == null) die(`${dir}/index.html is missing`)
  return { html, hash: sha256(html) }
}

/* ── The browser ── */

let pw
try { pw = await import('playwright-core') } catch { die('playwright-core is not installed in this folder (npm i playwright-core@<version from the brief>)', 2) }
let browser
try { browser = await pw.chromium.launch({ channel: 'chrome', headless: true }) } catch (e) { die(`Chrome could not start: ${String(e?.message || e).split('\n')[0]}`, 2) }

// The page is served from a private origin: /<side>/index.html is the version,
// /assets/… the climb's files. Nothing else loads.
const ORIGIN = 'https://page.climb.invalid'
const TYPES = { css: 'text/css', woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', html: 'text/html' }

async function newContext(vp, version, blocked, scale = 1) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: scale, reducedMotion: 'reduce', colorScheme: 'light',
    locale: 'en-US', timezoneId: 'UTC', javaScriptEnabled: false, serviceWorkers: 'block',
  })
  await context.clock.setFixedTime(new Date(target.clock))
  await context.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.origin === ORIGIN) {
      if (u.pathname === '/page/index.html') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: version.html })
      const m = u.pathname.match(/^\/assets\/([a-z0-9][a-z0-9._/-]*)$/i)
      const body = m && !m[1].includes('..') ? pinnedBytes(`assets/${m[1]}`) : null
      if (body) return route.fulfill({ status: 200, contentType: TYPES[m[1].split('.').pop().toLowerCase()] || 'application/octet-stream', body })
    }
    if (!u.protocol.startsWith('data')) blocked.add(u.href.slice(0, 120))
    return route.abort()
  })
  return context
}

// The page as a visitor sees it. kept/ and patch/ both sit one folder down,
// so ../assets/ resolves the same way for both.
async function openPage(vp, version, { scale = 1 } = {}) {
  const blocked = new Set()
  const context = await newContext(vp, version, blocked, scale)
  const page = await context.newPage()
  await page.goto(`${ORIGIN}/page/index.html`, { waitUntil: 'load', timeout: 60_000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  return { context, page, blocked }
}

// The contract every version keeps (target.json "contract"), checked in the
// rendered page: the words of the headline, the navigation links, the parts
// the judges can zoom on, and no request outside the climb's files.
async function contractProblems(page, blocked) {
  const C = target.contract || {}
  const problems = await page.evaluate(C => {
    const norm = s => String(s || '').replace(/[\u2013\u2014]/g, '—').replace(/\s+/g, ' ').trim().toLowerCase()
    const out = []
    const title = document.querySelector('[data-hc="hero-title"]')
    if (C.headline && (!title || norm(title.textContent) !== norm(C.headline))) out.push(`the element [data-hc="hero-title"] must read exactly "${C.headline}"${title ? ` (it reads "${title.textContent.replace(/\s+/g, ' ').trim().slice(0, 100)}")` : ' (there is none)'}`)
    const nav = document.querySelector('[data-hc="nav"]')
    if (!nav) out.push('the page has no [data-hc="nav"]')
    else for (const label of C.nav || []) {
      const hit = [...nav.querySelectorAll('a, button')].some(el => norm(el.textContent) === norm(label))
      if (!hit) out.push(`the navigation has no link or button reading "${label}"`)
    }
    for (const [hook, min] of Object.entries(C.hooks || {})) {
      const n = document.querySelectorAll(`[data-hc="${hook}"]`).length
      if (n < min) out.push(`the page has ${n} [data-hc="${hook}"]: at least ${min}`)
    }
    const text = norm(document.body.innerText)
    for (const t of C.texts || []) if (!text.includes(norm(t))) out.push(`the page must still say "${t}"`)
    if (document.querySelector('script, iframe, object, embed, base')) out.push('no <script>, <iframe>, <object>, <embed> or <base>')
    return out
  }, C)
  for (const b of blocked) problems.push(`the page asked for ${b}: only the climb's files under ../assets/ load, nothing from the web`)
  return problems
}

// The first screen, then the page in slices of about two screens.
const MAX_SLICES = 10
const snap = (page, o) => page.screenshot({ type: 'jpeg', animations: 'disabled', ...o })
async function settled(page, o) {
  let a = await snap(page, o)
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(250)
    const b = await snap(page, o)
    if (b.equals(a)) return b
    a = b
  }
  return a
}
async function views(page, vp, quality) {
  const out = { fold: await settled(page, { quality }) }
  const height = await page.evaluate(() => Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)))
  const n = Math.min(MAX_SLICES, Math.max(1, Math.ceil(height / (vp.height * 2))))
  const slice = Math.ceil(height / n)
  for (let i = 0; i < n; i++) {
    const y = i * slice, h = Math.min(slice, height - y)
    out[String(i + 1)] = await settled(page, { quality, fullPage: true, clip: { x: 0, y, width: vp.width, height: h } })
  }
  return out
}

async function capture(vp, version, quality) {
  const { context, page, blocked } = await openPage(vp, version)
  try { return { images: await views(page, vp, quality), problems: await contractProblems(page, blocked) } } finally { await context.close() }
}

// How far two pictures are: the share of pixels that differ by more than a
// faint shade, measured in the browser (no image library needed).
async function difference(a, b) {
  if (!a || !b) return 1
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    return await page.evaluate(async ([a, b]) => {
      const load = src => new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src })
      const [x, y] = await Promise.all([load(a), load(b)])
      if (x.width !== y.width || x.height !== y.height) return 1
      const c = document.createElement('canvas'); c.width = x.width; c.height = x.height
      const g = c.getContext('2d', { willReadFrequently: true })
      g.drawImage(x, 0, 0); const p = g.getImageData(0, 0, c.width, c.height).data
      g.clearRect(0, 0, c.width, c.height); g.drawImage(y, 0, 0); const q = g.getImageData(0, 0, c.width, c.height).data
      let off = 0
      for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 48) off++
      return off / (p.length / 4)
    }, [`data:image/jpeg;base64,${a.toString('base64')}`, `data:image/jpeg;base64,${b.toString('base64')}`])
  } finally { await context.close() }
}
const MATCH = 0.003 // at most 0.3% of the pixels may differ (JPEG noise, a caret)

// Every view of both versions: shots['kept-desktop-fold'], shots['new-mobile-3']…
async function shootBoth(quality) {
  const kept = readVersion('kept'), cand = readVersion('patch')
  const out = { kept, cand, shots: {}, problems: new Set() }
  for (const vp of target.viewports) {
    for (const [side, version] of [['kept', kept], ['new', cand]]) {
      const r = await capture(vp, version, quality)
      for (const [name, jpg] of Object.entries(r.images)) out.shots[`${side}-${vp.name}-${name}`] = jpg
      if (side === 'new') for (const p of r.problems) out.problems.add(`${vp.name}: ${p}`)
    }
  }
  return out
}

/* ── A judge looks closer ── */

const MAX_LOOKS = 12
async function look(round, seat) {
  const dir = `jury/round-${round}`
  const meta = JSON.parse(tree(`${dir}/judge-${seat}.meta.json`) || 'null') || die('take the round\'s captures first (the same command without --look)')
  const letter = String(opt('look') || '').toUpperCase()
  if (!['A', 'B'].includes(letter)) die('--look must be A or B')
  const logPath = `${dir}/judge-${seat}.looks.json`
  const log = JSON.parse(tree(logPath) || '[]')
  if (log.length >= MAX_LOOKS) die(`you have used your ${MAX_LOOKS} looks for this round`)
  const width = opt('width') ? Number(opt('width')) : null
  if (width != null && !(Number.isInteger(width) && width >= 320 && width <= 1920)) die('--width must be a whole number from 320 to 1920')
  const hooks = Object.keys(target.contract?.hooks || {})
  const hookArg = name => {
    const v = opt(name)
    if (v == null) return null
    const m = String(v).match(/^([a-z-]+)(?::(\d+))?$/)
    if (!m || !hooks.includes(m[1])) die(`--${name} must be one of ${hooks.join(', ')}, optionally followed by :2, :3… for the second, third…`)
    return { hook: m[1], index: Math.max(1, Number(m[2] || 1)) }
  }
  const zoom = hookArg('zoom'), hover = hookArg('hover')
  const tab = opt('tab') != null ? Number(opt('tab')) : null
  if (tab != null && !(Number.isInteger(tab) && tab >= 1 && tab <= 60)) die('--tab must be a whole number from 1 to 60')
  if ([zoom, hover, tab].filter(x => x != null).length > 1) die('use one of --zoom, --hover or --tab at a time')

  const base = width ? (target.viewports.find(v => v.width === width) || { name: `w${width}`, width, height: width < 768 ? 844 : 800 }) : target.viewports[0]
  const vp = { ...base, name: width ? `w${width}` : base.name }
  const side = meta.mapping[letter]
  const version = readVersion(side === 'new' ? 'patch' : 'kept')
  const evalDir = resolve(`eval-round-${round}-seat-${seat}`)
  mkdirSync(join(evalDir, 'looks'), { recursive: true })
  const n = log.length + 1
  const { context, page } = await openPage(vp, version, { scale: zoom || hover ? 2 : 1 })
  const files = []
  let found = ''
  const save = (name, jpg) => { const f = `looks/${n}-${letter}-${name}.jpg`; writeFileSync(join(evalDir, f), jpg); files.push(f) }
  try {
    const nth = ({ hook, index }) => page.locator(`[data-hc="${hook}"]`).nth(index - 1)
    if (zoom || hover) {
      const what = zoom || hover
      const el = nth(what)
      if (!(await el.count())) die(`there is no ${what.index > 1 ? `${what.index}th ` : ''}"${what.hook}" on the page at this width`)
      await el.scrollIntoViewIfNeeded()
      if (hover) { await el.hover(); await page.waitForTimeout(300) }
      const box = await el.boundingBox()
      const scrollY = await page.evaluate(() => window.scrollY)
      const pad = 24, x = Math.max(0, Math.floor(box.x - pad)), y = Math.max(0, Math.floor(box.y + scrollY - pad))
      const clip = { x, y, width: Math.min(vp.width - x, Math.ceil(box.width + 2 * pad)), height: Math.min(1400, Math.ceil(box.height + 2 * pad)) }
      save(`${vp.name}-${hover ? 'hover' : 'zoom'}-${what.hook}${what.index > 1 ? `-${what.index}` : ''}`, await snap(page, { quality: 80, fullPage: true, clip }))
    } else if (tab) {
      for (let i = 0; i < tab; i++) await page.keyboard.press('Tab')
      await page.waitForTimeout(200)
      found = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return 'nothing has focus'
        el.scrollIntoView({ block: 'center' })
        const hook = el.closest('[data-hc]')?.getAttribute('data-hc')
        const label = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60)
        return `focus on <${el.tagName.toLowerCase()}> "${label}"${hook ? ` inside "${hook}"` : ''}`
      })
      await page.waitForTimeout(200)
      save(`${vp.name}-tab${tab}`, await snap(page, { quality: 80 }))
    } else {
      for (const [name, jpg] of Object.entries(await views(page, vp, 75))) save(`${vp.name}-${name}`, jpg)
    }
  } finally { await context.close() }
  const entry = { version: letter, ...(width ? { width } : {}), ...(zoom ? { zoom: `${zoom.hook}:${zoom.index}` } : {}), ...(hover ? { hover: `${hover.hook}:${hover.index}` } : {}), ...(tab ? { tab, found } : {}), files }
  log.push(entry)
  writeFileSync(join(REPO, logPath), JSON.stringify(log, null, 2) + '\n')
  if (found) console.log(`After ${tab} Tab presses: ${found}.`)
  console.log(`Look ${n} of ${MAX_LOOKS}: open ${files.map(f => join(evalDir, f)).join(', ')}`)
}

/* ── Modes ── */

try {
  if (flag('stable')) {
    const kept = readVersion('kept')
    for (const vp of target.viewports) {
      const a = await capture(vp, kept, 75), b = await capture(vp, kept, 75)
      for (const name of Object.keys(a.images)) {
        const d = await difference(a.images[name], b.images[name])
        console.log(`${vp.name}-${name}: ${(d * 100).toFixed(3)}% of pixels differ · ${a.images[name].length} bytes${d <= MATCH ? ' · STABLE' : ' · NOT STABLE'}`)
      }
      for (const p of a.problems) console.log(`  contract · ${p}`)
    }
  } else {
    const round = Number(opt('round'))
    const role = opt('role')
    if (!Number.isInteger(round) || round < 0) die('--round must be a whole number')
    if (!['designer', 'judge'].includes(role)) die('--role must be designer or judge')
    const dir = `jury/round-${round}`
    const seat = Number(opt('seat'))
    if (role === 'judge' && ![1, 2, 3].includes(seat)) die('--seat must be 1, 2 or 3')
    if (opt('look') != null) {
      if (role !== 'judge') die('--look is for judges')
      await look(round, seat)
    } else {
      const commit = role === 'designer' || flag('commit-shots')
      if (commit) {
        let quality = 75, got
        for (;;) {
          got = await shootBoth(quality)
          const bytes = Object.values(got.shots).reduce((n, b) => n + b.length, 0)
          if (bytes <= target.shots_max_bytes || quality <= 35) break
          quality -= 15
        }
        rmSync(join(REPO, dir, 'shots'), { recursive: true, force: true })
        mkdirSync(join(REPO, dir, 'shots'), { recursive: true })
        const images = {}
        for (const [name, jpg] of Object.entries(got.shots)) { writeFileSync(join(REPO, dir, 'shots', `${name}.jpg`), jpg); images[`${name}.jpg`] = sha256(jpg) }
        const problems = [...got.problems]
        const manifest = { shoot: VERSION, round, url: target.url, clock: target.clock, quality, viewports: target.viewports, page: { kept: got.kept.hash, new: got.cand.hash }, contract: problems, images }
        writeFileSync(join(REPO, dir, 'shots', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
        const count = side => target.viewports.map(v => `${v.name} ${Object.keys(images).filter(k => k.startsWith(`${side}-${v.name}-`)).length}`).join(', ')
        console.log(`Captured round ${round} in ${dir}/shots/ (JPEG quality ${quality}): kept version ${count('kept')} pictures, new version ${count('new')}. Each view has its first screen (-fold) and the page in slices (-1, -2…).`)
        if (problems.length) {
          console.log(`Your page breaks the contract (${problems.length}); fix it and capture again:`)
          for (const p of problems.slice(0, 20)) console.log(`- ${p}`)
        }
        if (role === 'designer') { console.log('Open the first screens and the slices of both versions and look at them before you go on.'); process.exit(0) }
      }

      // A judge: capture again, compare with the committed shots, lay out A and B.
      const manifest = JSON.parse(tree(`${dir}/shots/manifest.json`) || 'null') || die(`${dir}/shots/manifest.json is missing: the round was not captured`)
      const got = commit ? null : await shootBoth(manifest.quality)
      const match = {}
      if (got) {
        if (manifest.page?.kept !== got.kept.hash || manifest.page?.new !== got.cand.hash) die('the committed shots were not taken from the pages in the repository')
        if (got.problems.size) die(`the new version breaks the page's contract (${[...got.problems][0]}): tell the owner`)
        for (const name of Object.keys(manifest.images)) {
          const committed = readFileSync(join(REPO, dir, 'shots', name))
          if (sha256(committed) !== manifest.images[name]) die(`${dir}/shots/${name} was changed after it was captured`)
          match[name.replace('.jpg', '')] = Number((await difference(committed, got.shots[name.replace('.jpg', '')])).toFixed(5))
        }
      }
      const mapping = randomInt(2) ? { A: 'kept', B: 'new' } : { A: 'new', B: 'kept' }
      const evalDir = resolve(`eval-round-${round}-seat-${seat}`)
      rmSync(evalDir, { recursive: true, force: true })
      const listing = {}
      for (const [letter, side] of Object.entries(mapping)) {
        mkdirSync(join(evalDir, letter), { recursive: true })
        listing[letter] = []
        for (const name of Object.keys(manifest.images).filter(k => k.startsWith(`${side}-`)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
          const file = name.slice(side.length + 1)
          writeFileSync(join(evalDir, letter, file), readFileSync(join(REPO, dir, 'shots', name)))
          listing[letter].push(file)
        }
      }
      writeFileSync(join(evalDir, 'manifest.json'), JSON.stringify({ page: target.name, versions: listing, views: target.viewports.map(v => ({ name: v.name, width: v.width, screen_height: v.height })), files: '<view>-fold.jpg is the first screen, before any scrolling; <view>-1.jpg, -2.jpg… are the whole page from top to bottom, in slices' }, null, 2) + '\n')
      writeFileSync(join(evalDir, 'brief.md'), pinned('BRIEF.md') || die('BRIEF.md could not be read'))
      const meta = { shoot: VERSION, round, seat, mapping, match }
      writeFileSync(join(REPO, dir, `judge-${seat}.meta.json`), JSON.stringify(meta, null, 2) + '\n')
      rmSync(join(REPO, dir, `judge-${seat}.looks.json`), { force: true })
      const off = Object.entries(match).filter(([, d]) => d > MATCH)
      if (off.length) console.log(`warning · your captures differ from the committed ones (${off.map(([n, d]) => `${n} ${(d * 100).toFixed(2)}%`).join(', ')}): say so in your verdict`)
      console.log(`Ready: judge from ${evalDir} only. Read brief.md there, then open every picture in A/ and B/ (${listing.A.length} and ${listing.B.length}). To look closer at one version, run the same command followed by --look A or --look B and one of --width <px>, --zoom <part>, --hover <part>, --tab <n> (${MAX_LOOKS} looks at most; parts: ${Object.keys(target.contract?.hooks || {}).join(', ')}). Then write ${dir}/judge-${seat}.json as brief.md says. Do not open ${dir}/judge-${seat}.meta.json, the other judges' files, patch/, kept/ or git log.`)
    }
  }
} finally { await browser.close() }
