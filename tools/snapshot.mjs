#!/usr/bin/env node
// Design Hillclimb · the starting page (maintainers only).
//
// Freezes the live page into one static HTML file a designer can rewrite: the
// page as an anonymous visitor sees it, with its data replayed from the
// fixtures, an optional v1 patch (CSS + texts) on top, every stylesheet
// inlined, scripts removed, pictures saved under assets/img/ and the web fonts
// replaced by the climb's own (assets/fonts.css).
//
//   node tools/snapshot.mjs --repo <repo> --url <url> --fixtures <file> [--css <file>] [--text <file>] --out kept/index.html
//
// Needs playwright-core and an installed Chrome. Run it from a folder outside
// the repository where playwright-core is installed.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const REPO = resolve(opt('repo') || '.')
const url = opt('url')
const fixtures = JSON.parse(readFileSync(opt('fixtures'), 'utf8'))
const hosts = ['qoyuqtiafuqqyarrnsxr.supabase.co']
const css = opt('css') ? readFileSync(opt('css'), 'utf8') : ''
const text = opt('text') ? JSON.parse(readFileSync(opt('text'), 'utf8')) : {}
const out = join(REPO, opt('out') || 'kept/index.html')
const block = ['/_vercel/insights', '/_vercel/speed-insights', 'googletagmanager.com', 'google-analytics.com']

const { chromium } = await import('playwright-core')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', colorScheme: 'light', locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block', bypassCSP: true })
await context.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'))
const keyOf = u => `GET ${new URL(u).pathname}${new URL(u).search}`
await context.route('**/*', route => {
  const u = route.request().url()
  if (block.some(b => u.includes(b))) return route.abort()
  if (!hosts.includes(new URL(u).host)) return route.continue()
  const hit = fixtures[`${route.request().method()} ${new URL(u).pathname}${new URL(u).search}`]
  if (!hit) { console.log(`missing fixture ${keyOf(u)}`); return route.abort() }
  return route.fulfill({ status: hit.status, contentType: hit.type, body: Buffer.from(hit.body, 'base64') })
})
const page = await context.newPage()
await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 })
await page.evaluate(() => document.fonts.ready)
// Scroll to the end and back so every reveal-on-scroll has run.
await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 30)) } window.scrollTo(0, 0) })
await page.waitForTimeout(800)
if (css) await page.addStyleTag({ content: css })
await page.evaluate(text => {
  for (const [hook, value] of Object.entries(text)) {
    const el = document.querySelector(`[data-hc="${CSS.escape(hook)}"]`)
    const walk = el && document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP })
    const node = walk?.nextNode()
    if (node) node.nodeValue = String(value)
  }
}, text)

// Every picture: saved once under assets/img/, referenced by path.
const pictures = await page.evaluate(() => [...new Set([...document.images].map(i => i.currentSrc || i.src))])
const saved = {}
mkdirSync(join(REPO, 'assets/img'), { recursive: true })
for (const src of pictures) {
  const res = await page.request.get(src)
  const body = await res.body()
  const ext = (res.headers()['content-type'] || '').includes('png') ? 'png' : (res.headers()['content-type'] || '').includes('svg') ? 'svg' : (res.headers()['content-type'] || '').includes('webp') ? 'webp' : 'jpg'
  const base = new URL(src).pathname.split('/').pop().replace(/\.[a-z0-9]+$/i, '').replace(/[^a-z0-9-]/gi, '-').slice(0, 40)
  const name = new URL(src).host === 'media.llmtimemachine.com' ? `run-${createHash('sha256').update(src).digest('hex').slice(0, 8)}.${ext}` : `${base}.${ext}`
  writeFileSync(join(REPO, 'assets/img', name), body)
  saved[src] = `../assets/img/${name}`
}

const html = await page.evaluate(saved => {
  const sheets = []
  for (const s of document.styleSheets) {
    if (s.href && s.href.includes('fonts.googleapis.com')) continue
    try { sheets.push([...s.cssRules].map(r => r.cssText).join('\n')) } catch {}
  }
  const doc = document.documentElement.cloneNode(true)
  for (const el of doc.querySelectorAll('script, link, noscript, style, iframe, meta[name="robots"]')) el.remove()
  for (const img of doc.querySelectorAll('img')) {
    const src = img.currentSrc || img.src
    const live = [...document.images].find(i => i.getAttribute('src') === img.getAttribute('src'))
    const abs = live ? (live.currentSrc || live.src) : src
    if (saved[abs]) img.setAttribute('src', saved[abs])
    img.removeAttribute('srcset'); img.removeAttribute('loading')
  }
  for (const a of doc.querySelectorAll('a[href^="/"]')) a.setAttribute('href', `https://llmtimemachine.com${a.getAttribute('href')}`)
  for (const el of doc.querySelectorAll('*')) for (const at of [...el.attributes]) if (/^on/i.test(at.name)) el.removeAttribute(at.name)
  const head = doc.querySelector('head')
  const keep = [...head.querySelectorAll('title, meta[charset], meta[name="viewport"]')].map(e => e.outerHTML).join('\n')
  head.innerHTML = `${keep}\n<link rel="stylesheet" href="../assets/fonts.css">\n<style>\n${sheets.join('\n')}\n</style>`
  return `<!DOCTYPE html>\n${doc.outerHTML}\n`
}, saved)
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, html)
console.log(`wrote ${out} (${html.length} bytes), ${Object.keys(saved).length} pictures`)
if (/url\(/.test(html)) console.log('note: the page still has url() references:', [...html.matchAll(/url\(([^)]{0,80})/g)].map(m => m[1]).slice(0, 10))
await browser.close()
