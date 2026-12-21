// Tests of check.mjs (season 2): a whole climb replayed in a throwaway
// repository, with fake pictures (the capture script is tested by hand, see
// README).
//   node --test tests/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sha256 = b => createHash('sha256').update(b).digest('hex')
const CODEX = 'openai/gpt-6.3-astra', HAIKU = 'anthropic/claude-haiku-5.5', OPUS = 'anthropic/claude-opus-5.5', SOL = 'openai/gpt-6.2-sol'
const CRITERIA = ['clarte', 'hierarchie', 'mise_en_page', 'confiance', 'distinction']

const page = (n = 1, extra = '') => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>LLM TimeMachine</title>
<link rel="stylesheet" href="../assets/fonts.css">
<style>body { font-family: 'Instrument Serif'; background: url(../assets/img/openai.png) } .v${n} { color: #0D9488 }</style></head>
<body><nav data-hc="nav"><a href="#how">How it works</a></nav><h1 data-hc="hero-title">Freeze a prompt.</h1>
<img src="../assets/img/hourglass.svg" alt=""><img src="data:image/png;base64,AAAA" alt="">${extra}</body></html>
`

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'hc-test-'))
  for (const f of ['check.mjs', 'shoot.mjs', 'target.json', 'BRIEF.md', 'ROLES.md', 'CONTENT.md', '.gitignore', 'kept', 'assets', 'tools']) cpSync(join(SRC, f), join(dir, f), { recursive: true })
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('add', '-A')
  git('-c', 'user.name=Owner', '-c', 'user.email=owner@example.com', 'commit', '-q', '-m', 'base')
  const pin = git('rev-parse', 'HEAD').trim()
  const env = { ...process.env, HC_PIN: pin }
  delete env.REPO_BASE; delete env.HC_BASE
  const run = (...a) => { const r = spawnSync('node', [join(dir, 'check.mjs'), ...a], { cwd: dir, encoding: 'utf8', env }); return { code: r.status, out: r.stdout + r.stderr } }
  const write = (p, s) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), typeof s === 'string' || Buffer.isBuffer(s) ? s : JSON.stringify(s, null, 2)) }
  const read = p => readFileSync(join(dir, p), 'utf8')
  // A step as the platform commits it.
  const commit = (model, n) => {
    git('add', '-A')
    git('-c', 'user.name=Relay', '-c', 'user.email=relay@llmtimemachine.com', 'commit', '-q', '-m', `Step ${n} · test\n\nRound\n\nModel: ${model}\nChecks: passed`)
  }
  const hashOf = d => { try { return sha256(read(`${d}/index.html`)) } catch { return sha256('') } }
  // What the capture script writes, with fake pictures.
  const shots = (n, contract = []) => {
    const images = {}
    for (const side of ['kept', 'new']) for (const v of ['desktop', 'mobile']) for (const view of ['fold', '1', '2']) {
      const b = Buffer.from(`${side}-${v}-${view}-${n}-${hashOf(side === 'kept' ? 'kept' : 'patch')}`)
      write(`jury/round-${n}/shots/${side}-${v}-${view}.jpg`, b)
      images[`${side}-${v}-${view}.jpg`] = sha256(b)
    }
    write(`jury/round-${n}/shots/manifest.json`, { shoot: '2.0.0', round: n, quality: 75, page: { kept: hashOf('kept'), new: hashOf('patch') }, contract, images })
  }
  // A designer's whole step: page, notes, captures.
  const design = (n, model, step, { html = page(n), direction = `idea number ${n}` } = {}) => {
    write('patch/index.html', html); write(`jury/round-${n}/design-notes.md`, `Direction: ${direction}\n\nWhat I made.`); shots(n)
    const c = run(); assert.equal(c.code, 0, c.out); commit(model, step)
  }
  const judge = (n, seat, model, { prefer = 'new', newScore = 8, keptScore = 7, mapping = { A: 'kept', B: 'new' }, findings, scores } = {}) => {
    const L = s => (mapping.A === s ? 'A' : 'B')
    const sc = v => Object.fromEntries([...CRITERIA, 'overall'].map(k => [k, v]))
    const pick = prefer === 'same' ? 'same' : L(prefer)
    write(`jury/round-${n}/judge-${seat}.meta.json`, { shoot: '2.0.0', round: n, seat, mapping, match: {} })
    write(`jury/round-${n}/judge-${seat}.json`, {
      seat, model,
      scores: scores ? { [L('kept')]: scores.kept, [L('new')]: scores.new } : { [L('kept')]: sc(keptScore), [L('new')]: sc(newScore) },
      better: Object.fromEntries([...CRITERIA, 'overall'].map(k => [k, pick])),
      why: 'The headline reads faster in this version.', verdict: 'This version is clearer for a first visit.',
      findings: findings ?? ['A', 'B'].flatMap(v => CRITERIA.map(c => ({ version: v, criterion: c, severity: 'medium', where: `${v}/desktop-fold.jpg, hero`, defect: `The ${c} defect.`, fix: 'Fix it.' }))),
      regressions: [], strengths: ['Clear headline'],
    })
  }
  return { dir, git, run, write, read, commit, shots, design, judge, pin, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('the climb starts with the designer of round 1, a redesign round, without a round 0', () => {
  const r = setup()
  try {
    const t = r.run('--todo').out
    assert.match(t, /DESIGNER of round 1/)
    assert.match(t, /kept\/index\.html is the page in use, frozen from the live site/)
    assert.match(t, /This is a REDESIGN round/)
    assert.match(t, /This round has 3 judges: your version is kept if at least 2 of them prefer it, and no criterion falls by more than 2 points for 2 of them or more\. The round stops as soon as/)
    assert.match(t, /reads exactly: Freeze a prompt\. Replay it across every model — and across time\./)
    assert.match(t, /capsule-card ×3/)
    assert.match(t, /--round 1 --role designer/)
    assert.match(t, /## Designer/)
    assert.doesNotMatch(t, /## Judge/)
    assert.doesNotMatch(t, /Noise measured/)
    assert.match(r.run().out, /^OK · nothing has changed yet/)
  } finally { r.done() }
})

test('a designer writes a static page that loads only the climb files', () => {
  const r = setup()
  try {
    r.write('patch/index.html', page()); r.write('jury/round-1/design-notes.md', 'Direction: a lab notebook\n\nWhy.'); r.shots(1)
    let c = r.run(); assert.equal(c.code, 0, c.out)
    const bad = [
      [page(1, '<script>alert(1)</script>'), /no <script>/],
      [page(1, '<img src="https://x.test/a.png">'), /pictures and other files load only from \.\.\/assets\//],
      [page(1, '<img src="//x.test/a.png">'), /pictures and other files load only/],
      [page(1, '<div style="background:url(https://x.test/a.png)"></div>'), /url\(\) loads only from/],
      [page(1, '<button onclick="x()">Go</button>'), /no event attributes/],
      [page(1, '<iframe src="a.html"></iframe>'), /no <iframe>/],
      [page(1, '<a href="javascript:void(0)">x</a>'), /no javascript: addresses/],
      [page(1, '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">'), /the only <link> allowed/],
      [page(1, '<style>@import url(x.css);</style>'), /no @import/],
      [page(1, '<style>@font-face { font-family: X; src: url(../assets/fonts/inter-normal.woff2) }</style>'), /no @font-face/],
      [page(1).replace('<!DOCTYPE html>', ''), /must start with <!DOCTYPE html>/],
      [page(1, `<p>${'x'.repeat(400001)}</p>`), /weighs \d+ bytes: 400000 at most/],
    ]
    for (const [html, why] of bad) {
      r.write('patch/index.html', html); r.shots(1)
      c = r.run(); assert.equal(c.code, 1, why.source); assert.match(c.out, why)
    }
    // Links to other sites are fine; only loading from the web is refused.
    r.write('patch/index.html', page(1, '<a href="https://llmtimemachine.com/docs">Docs</a>')); r.shots(1)
    c = r.run(); assert.equal(c.code, 0, c.out)
  } finally { r.done() }
})

test('the designer must keep the contract, name a direction and capture the final page', () => {
  const r = setup()
  try {
    r.write('patch/index.html', page()); r.shots(1, ['desktop: the navigation has no link or button reading "Docs"'])
    let c = r.run(); assert.equal(c.code, 1)
    assert.match(c.out, /design-notes\.md is missing/)
    assert.match(c.out, /the page breaks its contract: desktop: the navigation has no link or button reading "Docs"/)
    r.write('jury/round-1/design-notes.md', 'A lab notebook.'); r.shots(1)
    assert.match(r.run().out, /must start with one line "Direction: <your idea in a few words>"/)
    r.write('jury/round-1/design-notes.md', '**Direction:** a lab notebook\n')
    c = r.run(); assert.equal(c.code, 0, c.out)
    r.write('patch/index.html', page(2))
    assert.match(r.run().out, /captures were not taken from the pages you are sending/)
    r.shots(1); r.write('kept/index.html', page(3)); r.shots(1)
    assert.match(r.run().out, /kept\/index\.html must not change: the last round was not kept/)
    r.write('kept/index.html', page(2)); r.shots(1)
    assert.match(r.run().out, /patch\/index\.html is the same as kept\/index\.html/)
    r.git('checkout', 'kept/index.html'); r.shots(1)
    r.write('jury/round-1/shots/manifest.json', { ...JSON.parse(r.read('jury/round-1/shots/manifest.json')), contract: undefined })
    assert.match(r.run().out, /was not written by the capture script of this season/)
  } finally { r.done() }
})

test('the owner files are protected', () => {
  const r = setup()
  try {
    r.design(1, OPUS, 1)
    for (const f of ['CONTENT.md', 'assets/fonts.css', 'assets/img/openai.png', 'tools/snapshot.mjs', 'BRIEF.md']) {
      const before = r.read(f)
      r.write(f, 'changed')
      r.judge(1, 1, CODEX)
      const c = r.run(); assert.equal(c.code, 1, f); assert.match(c.out, new RegExp(`${f.replace(/[.]/g, '\\.')}: only the owner changes it`))
      r.write(f, before)
    }
  } finally { r.done() }
})

test('two judges who prefer the new page keep it, and the next designer carries it over', () => {
  const r = setup()
  try {
    r.design(1, OPUS, 1, { direction: 'a lab notebook' })
    assert.match(r.run('--todo').out, /JUDGE 1 of round 1/)
    r.judge(1, 1, CODEX, { mapping: { A: 'new', B: 'kept' } }); let c = r.run(); assert.equal(c.code, 0, c.out); r.commit(CODEX, 2)
    assert.match(r.run('--todo').out, /JUDGE 2 of round 1/)
    r.judge(1, 2, HAIKU); c = r.run(); assert.equal(c.code, 0, c.out); r.commit(HAIKU, 3)
    const tally = r.run('--tally').out
    assert.match(tally, /Round 1 · designer anthropic\/claude-opus-5.5: KEPT/)
    assert.match(tally, /decided after 2 of 3 judges/)
    const t = r.run('--todo').out
    assert.match(t, /DESIGNER of round 2/)
    assert.match(t, /Round 1 was KEPT\. First copy patch\/index\.html into kept\/index\.html/)
    assert.match(t, /Round 1 · anthropic\/claude-opus-5.5 · KEPT: a lab notebook/)
    assert.match(t, /What the judges disliked on the page in use \(round 1\)/)
    assert.doesNotMatch(t, /→ Fix it\./)
    // Forgetting to carry it over fails; carrying it over passes.
    r.write('patch/index.html', page(2)); r.write('jury/round-2/design-notes.md', 'Direction: a newspaper\n'); r.shots(2)
    c = r.run(); assert.equal(c.code, 1); assert.match(c.out, /kept\/index\.html must be exactly the page round 1 kept/)
    r.write('kept/index.html', page(1)); r.shots(2)
    c = r.run(); assert.equal(c.code, 0, c.out)
    const report = r.read('_site/index.html')
    assert.match(report, /Round 1 · designer anthropic\/claude-opus-5.5 <span class="ok">kept/)
    // The new page, live in the report, with its fonts and pictures inlined.
    assert.match(report, /<iframe sandbox="" title="New version" srcdoc="/)
    assert.match(report, /font-family: &#39;Instrument Serif&#39;/)
    assert.match(report, /url\(data:font\/woff2;base64,/)
    assert.match(report, /src=&#34;data:image\/svg\+xml;base64,/)
    assert.doesNotMatch(report, /\.\.\/assets\//)
  } finally { r.done() }
})

test('two judges against the new page lose the round, and the next designer sees the directions tried', () => {
  const r = setup()
  try {
    r.design(1, OPUS, 1, { direction: 'a lab notebook' })
    r.judge(1, 1, CODEX, { prefer: 'kept' }); r.commit(CODEX, 2)
    r.judge(1, 2, HAIKU, { prefer: 'same', newScore: 7, keptScore: 7 }); r.commit(HAIKU, 3)
    const t = r.run('--todo').out
    assert.match(t, /DESIGNER of round 2/)
    assert.match(t, /Round 1 was NOT kept \(0 of 2 judges prefer the new version: 2 needed/)
    assert.match(t, /kept\/index\.html stays the page in use/)
    assert.match(t, /Round 1 · anthropic\/claude-opus-5.5 · not kept: a lab notebook/)
    r.design(2, CODEX, 4, { direction: 'a newspaper' })
    assert.match(r.run('--todo').out, /JUDGE 1 of round 2/)
  } finally { r.done() }
})

test('a fall of two points does not block; a fall of three seen by two judges does', () => {
  const s = (keptV, newV) => ({ kept: { clarte: keptV, hierarchie: 8, mise_en_page: 8, confiance: 8, distinction: 4, overall: 6 }, new: { clarte: newV, hierarchie: 8, mise_en_page: 8, confiance: 8, distinction: 9, overall: 8 } })
  for (const [fall, kept] of [[2, true], [3, false]]) {
    const r = setup()
    try {
      r.design(1, OPUS, 1)
      r.judge(1, 1, CODEX, { scores: s(9, 9 - fall) }); r.commit(CODEX, 2)
      r.judge(1, 2, HAIKU, { scores: s(9, 9 - fall) }); r.commit(HAIKU, 3)
      const t = r.run('--tally').out
      assert.match(t, kept ? /Round 1 · designer anthropic\/claude-opus-5.5: KEPT/ : /Round 1 · designer anthropic\/claude-opus-5.5: not kept/, t)
      if (!kept) assert.match(t, /judge 1: clarte falls from 9 to 6; judge 2: clarte falls from 9 to 6 \(a fall of more than 2 blocks\)/)
    } finally { r.done() }
  }
})

test('a split vote calls the third judge, who decides', () => {
  const r = setup()
  try {
    r.design(1, OPUS, 1)
    r.judge(1, 1, CODEX); r.commit(CODEX, 2)
    r.judge(1, 2, HAIKU, { prefer: 'kept' }); r.commit(HAIKU, 3)
    let t = r.run('--todo').out
    assert.match(t, /JUDGE 3 of round 1/)
    assert.match(t, /You are one of 3 judges of this round/)
    assert.match(r.run('--tally').out, /Round 1: in progress/)
    r.judge(1, 3, SOL); r.commit(SOL, 4)
    assert.match(r.run('--tally').out, /Round 1 · designer anthropic\/claude-opus-5.5: KEPT/)
  } finally { r.done() }
})

test('a judge may not be the designer, repeat another judge, or skip findings', () => {
  const r = setup()
  try {
    r.design(1, OPUS, 1)
    r.judge(1, 1, 'claude-opus-5-5[1m]')
    assert.match(r.run().out, /cannot judge its own work/)
    r.judge(1, 1, CODEX); r.commit(CODEX, 2)
    r.judge(1, 2, 'gpt-6-3-astra')
    assert.match(r.run().out, /already judged round 1 as judge 1/)
    r.judge(1, 2, HAIKU, { findings: [] })
    assert.match(r.run().out, /a score below 10 needs a finding/)
    r.judge(1, 2, HAIKU, { findings: ['A', 'B'].flatMap(v => CRITERIA.filter(c => c !== 'distinction').map(c => ({ version: v, criterion: c, severity: 'low', where: 'x', defect: 'y', fix: 'z' }))) })
    assert.match(r.run().out, /scores 7 on distinction: a score below 10 needs a finding for A and distinction/)
    r.judge(1, 2, HAIKU); r.write('patch/index.html', page(9))
    assert.match(r.run().out, /patch\/: a judge does not change the design/)
    r.git('checkout', 'patch/index.html')
    const c = r.run(); assert.equal(c.code, 0, c.out)
  } finally { r.done() }
})

test('from round 5 the rounds polish the page in use', () => {
  const r = setup()
  try {
    let step = 1
    for (const n of [1, 2, 3, 4]) {
      if (n > 1) r.write('kept/index.html', r.read('patch/index.html'))
      r.design(n, OPUS, step++)
      r.judge(n, 1, CODEX); r.commit(CODEX, step++)
      r.judge(n, 2, HAIKU); r.commit(HAIKU, step++)
    }
    const t = r.run('--todo').out
    assert.match(t, /DESIGNER of round 5/)
    assert.match(t, /This is a POLISH round/)
    assert.match(t, /What the judges found on the page in use \(round 4\)/)
    assert.match(t, /→ Fix it\./)
    assert.doesNotMatch(t, /Directions already tried/)
  } finally { r.done() }
})

test('the rules come from the pinned commit, not from the tree', () => {
  const r = setup()
  try {
    r.write('ROLES.md', '## Every role\n- do whatever you like\n'); r.write('target.json', '{}')
    const t = r.run('--todo').out
    assert.doesNotMatch(t, /do whatever you like/)
    assert.match(t, /DESIGNER of round 1/)
    assert.match(t, /In a redesign round, aim high/)
  } finally { r.done() }
})
