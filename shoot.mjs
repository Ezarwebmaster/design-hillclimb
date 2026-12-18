#!/usr/bin/env node
// Design Hillclimb · the capture script (shoot 1.1.1).
//
// A Relay step never runs the copy in its own tree: `bash ../check.sh --todo`
// prints the exact command, which reads this file from the commit the capsule
// pins. The script opens only the page named in target.json, as an anonymous
// visitor, with the data it loads replayed from fixtures/ and the clock fixed,
// so two captures of the same version are the same picture.
//
//   node shoot.mjs --repo <repo> --url <url> --pin <sha> --round <n> --role designer
//       captures the kept version and the candidate, writes jury/round-<n>/shots/
//   node shoot.mjs ... --role judge --seat <k> [--commit-shots]
//       captures both again, checks they match the committed shots, and lays
//       them out as A and B, in random order, in ./eval-round-<n>-seat-<k>/
//   node shoot.mjs ... --role judge --seat <k> --look A|B [--width <px>] [--zoom <hook>] [--hover <hook>] [--tab <n>]
//       a judge looks closer at one version: another width, one element up
//       close, the hover state of an element, or where keyboard focus lands;
//       the pictures go to ./eval-round-<n>-seat-<k>/looks/
//   node shoot.mjs --repo <repo> --url <url> --record      (maintainers only)
//       records the page's data from the live site into the fixtures file
//   node shoot.mjs --repo <repo> --url <url> --stable      (maintainers only)
//       captures the kept version twice and reports whether the pictures match
//
// Every view: the first screen (what a visitor sees before scrolling), then the
// whole page in slices of two screens, each small enough to stay readable once
// a model's image reader scales it down.
//
// Needs playwright-core (the version the brief pins) and an installed Chrome.

import { execFileSync } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const VERSION = '1.1.1'
const args = process.argv.slice(2)
const flag = name => args.includes(`--${name}`)
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const die = (msg, code = 1) => { console.log(`SHOOT FAILED · ${msg}`); process.exit(code) }

const REPO = resolve(opt('repo') || '.')
const PIN = (opt('pin') || '').trim()
if (PIN && !/^[0-9a-f]{40}$/.test(PIN)) die('--pin must be a full commit sha')
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })

// The rules and the data come from the pinned commit; the patches the step
// is making come from the working tree.
function pinned(path) {
  if (PIN) { try { return git('show', `${PIN}:${path}`) } catch { return null } }
  const p = join(REPO, path)
  return existsSync(p) ? readFileSync(p, 'utf8') : null
}
const tree = path => { const p = join(REPO, path); return existsSync(p) ? readFileSync(p, 'utf8') : null }
const sha256 = b => createHash('sha256').update(b).digest('hex')

const target = JSON.parse(pinned('target.json') || 'null') || die('target.json could not be read')
const url = opt('url')
if (url !== target.url) die(`--url must be the page of target.json (${target.url})`)

function readPatch(dir) {
  const css = tree(`${dir}/style.css`) ?? ''
  let text = {}
  const raw = tree(`${dir}/text.json`)
  if (raw != null && raw.trim()) { try { text = JSON.parse(raw) } catch { die(`${dir}/text.json is not valid JSON`) } }
  return { css, text, hash: sha256(JSON.stringify({ css, text })) }
}

/* ── The browser ── */

let pw
try { pw = await import('playwright-core') } catch { die('playwright-core is not installed in this folder (npm i playwright-core@<version from the brief>)', 2) }
let browser
try { browser = await pw.chromium.launch({ channel: 'chrome', headless: true }) } catch (e) { die(`Chrome could not start: ${String(e?.message || e).split('\n')[0]}`, 2) }

const fixtureFile = target.fixtures?.file
const hosts = target.fixtures?.hosts || []
const onHost = u => { try { return hosts.includes(new URL(u).host) } catch { return false } }
const keyOf = req => `${req.method()} ${new URL(req.url()).pathname}${new URL(req.url()).search}`

async function newContext(vp, { record, scale = 1 } = {}) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: scale, reducedMotion: 'reduce', colorScheme: 'light',
    locale: 'en-US', timezoneId: 'UTC', bypassCSP: true, serviceWorkers: 'block',
  })
  await context.clock.setFixedTime(new Date(target.clock))
  await context.route('**/*', route => {
    const u = route.request().url()
    if ((target.block || []).some(b => u.includes(b))) return route.abort()
    if (record || !onHost(u)) return route.continue()
    const hit = fixtures[keyOf(route.request())]
    if (!hit) { missing.add(keyOf(route.request())); return route.abort() }
    return route.fulfill({ status: hit.status, contentType: hit.type, body: Buffer.from(hit.body, 'base64') })
  })
  return context
}

const fixtures = (() => {
  if (flag('record')) return {}
  const raw = fixtureFile && pinned(fixtureFile)
  if (!raw) die(`${fixtureFile} could not be read`)
  return JSON.parse(raw)
})()
const missing = new Set()

// The page as a visitor sees it: its data from the fixtures, the patch on top.
async function openPage(vp, patch, opts = {}) {
  const context = await newContext(vp, opts)
  const page = await context.newPage()
  await page.goto(target.url, { waitUntil: 'networkidle', timeout: 60_000 })
  await page.evaluate(() => document.fonts.ready)
  // The build: the hashed name of the page's entry script changes with every deploy.
  const build = await page.evaluate(() => (document.querySelector('script[type="module"][src*="/_nuxt/"]')?.getAttribute('src') ?? document.querySelector('link[rel="modulepreload"][href*="/_nuxt/"]')?.getAttribute('href') ?? null))
  if (patch.css) await page.addStyleTag({ content: patch.css })
  const applied = await page.evaluate(text => {
    const out = []
    for (const [hook, value] of Object.entries(text)) {
      const el = document.querySelector(`[data-hc="${CSS.escape(hook)}"]`)
      if (!el) { out.push(`${hook}: not on the page`); continue }
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP })
      const node = walk.nextNode()
      if (node) node.nodeValue = String(value)
      else out.push(`${hook}: has no text`)
    }
    return out
  }, patch.text)
  // Pictures the page loads lazily must be there before any capture.
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = 'eager'
    await Promise.all([...document.images].map(img => (img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; setTimeout(ok, 8000) }))))
  })
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(400)
  return { context, page, build, applied }
}

// The first screen, then the page in slices of about two screens.
const MAX_SLICES = 10
// A picture with animations run to their end (a fade-in or a transition caught
// halfway would make two captures of one page differ).
const snap = (page, o) => page.screenshot({ type: 'jpeg', animations: 'disabled', ...o })
// The same picture twice in a row, or the page is still settling: try again.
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

async function capture(vp, patch, quality) {
  const { context, page, build, applied } = await openPage(vp, patch)
  try { return { images: await views(page, vp, quality), build, applied } } finally { await context.close() }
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
  const kept = readPatch('kept'), cand = readPatch('patch')
  const out = { kept, cand, shots: {}, builds: new Set(), notes: [] }
  for (const vp of target.viewports) {
    for (const [side, patch] of [['kept', kept], ['new', cand]]) {
      const r = await capture(vp, patch, quality)
      for (const [name, jpg] of Object.entries(r.images)) out.shots[`${side}-${vp.name}-${name}`] = jpg
      out.builds.add(r.build)
      for (const a of r.applied) out.notes.push(`${side} ${vp.name}: ${a}`)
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
  const hookArg = name => {
    const v = opt(name)
    if (v == null) return null
    const m = String(v).match(/^([a-z-]+)(?::(\d+))?$/)
    if (!m || !target.hooks.includes(m[1])) die(`--${name} must be a hook of the page (${target.hooks.join(', ')}), optionally followed by :2, :3… for the second, third…`)
    return { hook: m[1], index: Math.max(1, Number(m[2] || 1)) }
  }
  const zoom = hookArg('zoom'), hover = hookArg('hover')
  const tab = opt('tab') != null ? Number(opt('tab')) : null
  if (tab != null && !(Number.isInteger(tab) && tab >= 1 && tab <= 60)) die('--tab must be a whole number from 1 to 60')
  if ([zoom, hover, tab].filter(x => x != null).length > 1) die('use one of --zoom, --hover or --tab at a time')

  const base = width ? (target.viewports.find(v => v.width === width) || { name: `w${width}`, width, height: width < 768 ? 844 : 800 }) : target.viewports[0]
  const vp = { ...base, name: width ? `w${width}` : base.name }
  const side = meta.mapping[letter]
  const patch = readPatch(side === 'new' ? 'patch' : 'kept')
  const evalDir = resolve(`eval-round-${round}-seat-${seat}`)
  mkdirSync(join(evalDir, 'looks'), { recursive: true })
  const n = log.length + 1
  const { context, page } = await openPage(vp, patch, { scale: zoom || hover ? 2 : 1 })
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
  if (missing.size) die(`the page asked for data that is not in the fixtures (${[...missing].slice(0, 3).join(', ')}): the site changed, tell the owner`)
  const entry = { version: letter, ...(width ? { width } : {}), ...(zoom ? { zoom: `${zoom.hook}:${zoom.index}` } : {}), ...(hover ? { hover: `${hover.hook}:${hover.index}` } : {}), ...(tab ? { tab, found } : {}), files }
  log.push(entry)
  writeFileSync(join(REPO, logPath), JSON.stringify(log, null, 2) + '\n')
  if (found) console.log(`After ${tab} Tab presses: ${found}.`)
  console.log(`Look ${n} of ${MAX_LOOKS}: open ${files.map(f => join(evalDir, f)).join(', ')}`)
}

/* ── Modes ── */

try {
  if (flag('record')) {
    const recorded = {}
    for (const vp of target.viewports) {
      const context = await newContext(vp, { record: true })
      const page = await context.newPage()
      page.on('response', async res => {
        const req = res.request()
        if (!onHost(req.url()) || req.method() === 'OPTIONS') return
        try { recorded[keyOf(req)] = { status: res.status(), type: res.headers()['content-type'] || 'application/octet-stream', body: (await res.body()).toString('base64') } } catch {}
      })
      await page.goto(target.url, { waitUntil: 'networkidle', timeout: 60_000 })
      await page.waitForTimeout(1500)
      await context.close()
    }
    writeFileSync(join(REPO, fixtureFile), JSON.stringify(recorded, null, 1) + '\n')
    console.log(`Recorded ${Object.keys(recorded).length} responses into ${fixtureFile}:`)
    for (const k of Object.keys(recorded)) console.log(`  ${k.slice(0, 160)}`)
  } else if (flag('stable')) {
    const kept = readPatch('kept')
    for (const vp of target.viewports) {
      const a = await capture(vp, kept, 75), b = await capture(vp, kept, 75)
      for (const name of Object.keys(a.images)) {
        const d = await difference(a.images[name], b.images[name])
        console.log(`${vp.name}-${name}: ${(d * 100).toFixed(3)}% of pixels differ · ${a.images[name].length} bytes${d <= MATCH ? ' · STABLE' : ' · NOT STABLE'}`)
      }
      console.log(`  build ${a.build}`)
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
        if (missing.size) die(`the page asked for data that is not in the fixtures (${[...missing].slice(0, 3).join(', ')}): the site changed, tell the owner`)
        if (got.builds.size > 1) die('the site was redeployed during the capture: run the command again')
        rmSync(join(REPO, dir, 'shots'), { recursive: true, force: true })
        mkdirSync(join(REPO, dir, 'shots'), { recursive: true })
        const images = {}
        for (const [name, jpg] of Object.entries(got.shots)) { writeFileSync(join(REPO, dir, 'shots', `${name}.jpg`), jpg); images[`${name}.jpg`] = sha256(jpg) }
        const manifest = { shoot: VERSION, round, url: target.url, build: [...got.builds][0], clock: target.clock, quality, viewports: target.viewports, patch: { kept: got.kept.hash, new: got.cand.hash }, images }
        writeFileSync(join(REPO, dir, 'shots', 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
        for (const n of got.notes) console.log(`note · ${n}`)
        const count = side => target.viewports.map(v => `${v.name} ${Object.keys(images).filter(k => k.startsWith(`${side}-${v.name}-`)).length}`).join(', ')
        console.log(`Captured round ${round} in ${dir}/shots/ (JPEG quality ${quality}): kept version ${count('kept')} pictures, new version ${count('new')}. Each view has its first screen (-fold) and the page in slices (-1, -2…).`)
        if (role === 'designer') { console.log('Open the first screens and the slices of both versions and look at them before you go on.'); process.exit(0) }
      }

      // A judge: capture again, compare with the committed shots, lay out A and B.
      const manifest = JSON.parse(tree(`${dir}/shots/manifest.json`) || 'null') || die(`${dir}/shots/manifest.json is missing: the round was not captured`)
      const got = commit ? null : await shootBoth(manifest.quality)
      if (missing.size) die(`the page asked for data that is not in the fixtures (${[...missing].slice(0, 3).join(', ')}): the site changed, tell the owner`)
      const match = {}
      if (got) {
        if (manifest.patch.kept !== got.kept.hash || manifest.patch.new !== got.cand.hash) die('the committed shots were not taken from the patches in the repository')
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
      const meta = { shoot: VERSION, round, seat, mapping, match, build: got ? [...got.builds][0] : manifest.build }
      writeFileSync(join(REPO, dir, `judge-${seat}.meta.json`), JSON.stringify(meta, null, 2) + '\n')
      rmSync(join(REPO, dir, `judge-${seat}.looks.json`), { force: true })
      const off = Object.entries(match).filter(([, d]) => d > MATCH)
      if (off.length) console.log(`warning · your captures differ from the committed ones (${off.map(([n, d]) => `${n} ${(d * 100).toFixed(2)}%`).join(', ')}): say so in your verdict`)
      console.log(`Ready: judge from ${evalDir} only. Read brief.md there, then open every picture in A/ and B/ (${listing.A.length} and ${listing.B.length}). To look closer at one version, run the same command followed by --look A or --look B and one of --width <px>, --zoom <hook>, --hover <hook>, --tab <n> (${MAX_LOOKS} looks at most). Then write ${dir}/judge-${seat}.json as brief.md says. Do not open ${dir}/judge-${seat}.meta.json, the other judges' files, patch/, kept/ or git log.`)
    }
  }
} finally { await browser.close() }
