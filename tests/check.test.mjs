// Tests of check.mjs: a whole climb replayed in a throwaway repository, with
// fake pictures (the capture script is tested by hand, see README).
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
const CODEX = 'openai/gpt-5.5-codex', HAIKU = 'anthropic/claude-haiku-5.5', OPUS = 'anthropic/claude-opus-5.5', SOL = 'openai/gpt-6.2-sol'

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'hc-test-'))
  for (const f of ['check.mjs', 'shoot.mjs', 'target.json', 'BRIEF.md', 'ROLES.md', '.gitignore', 'kept', 'patch', 'fixtures', 'jury']) cpSync(join(SRC, f), join(dir, f), { recursive: true })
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
  const patchHash = d => {
    const css = (() => { try { return read(`${d}/style.css`) } catch { return '' } })()
    const raw = (() => { try { return read(`${d}/text.json`) } catch { return null } })()
    const text = raw != null && raw.trim() ? JSON.parse(raw) : {}
    return sha256(JSON.stringify({ css, text }))
  }
  // What the capture script writes, with fake pictures.
  const shots = n => {
    const images = {}
    for (const side of ['kept', 'new']) for (const v of ['desktop', 'mobile']) for (const view of ['fold', '1', '2']) {
      const b = Buffer.from(`${side}-${v}-${view}-${n}-${patchHash(side === 'kept' ? 'kept' : 'patch')}`)
      write(`jury/round-${n}/shots/${side}-${v}-${view}.jpg`, b)
      images[`${side}-${v}-${view}.jpg`] = sha256(b)
    }
    write(`jury/round-${n}/shots/manifest.json`, { shoot: '1.0.0', round: n, build: '/_nuxt/x.js', quality: 75, patch: { kept: patchHash('kept'), new: patchHash('patch') }, images })
  }
  const judge = (n, seat, model, { prefer = 'new', newScore = 8, keptScore = 7, mapping = { A: 'kept', B: 'new' }, findings } = {}) => {
    const L = s => (mapping.A === s ? 'A' : 'B')
    const sc = v => ({ clarte: v, hierarchie: v, mise_en_page: v, confiance: v, overall: v })
    const pick = prefer === 'same' ? 'same' : L(prefer)
    const all = ['clarte', 'hierarchie', 'mise_en_page', 'confiance']
    write(`jury/round-${n}/judge-${seat}.meta.json`, { shoot: '1.0.0', round: n, seat, mapping, match: {} })
    write(`jury/round-${n}/judge-${seat}.json`, {
      seat, model,
      scores: { [L('kept')]: sc(keptScore), [L('new')]: sc(newScore) },
      better: Object.fromEntries([...all, 'overall'].map(k => [k, pick])),
      why: 'The headline reads faster in this version.', verdict: 'This version is clearer for a first visit.',
      findings: findings ?? ['A', 'B'].flatMap(v => all.map(c => ({ version: v, criterion: c, severity: 'medium', where: `${v}/desktop.jpg, hero`, defect: 'The lead text is long.', fix: 'Shorten it.' }))),
      regressions: [], strengths: ['Clear headline'],
    })
  }
  return { dir, git, run, write, read, commit, shots, judge, pin, done: () => rmSync(dir, { recursive: true, force: true }) }
}

// Round 0 (two judges on the same page), as the climb starts.
function calibrate(r) {
  r.shots(0); r.judge(0, 1, CODEX, { prefer: 'same', newScore: 7, keptScore: 7 }); r.commit(CODEX, 1)
  r.judge(0, 2, HAIKU, { prefer: 'same', newScore: 6, keptScore: 7 }); r.commit(HAIKU, 2)
}
const css = '[data-hc="hero-lead"] { font-size: 18px; max-width: 34rem; }\n@media (max-width: 600px) { [data-hc="hero"] h1 { font-size: 36px; } }\n'

test('the first step is judge 1 of round 0, who also takes the captures', () => {
  const r = setup()
  try {
    const t = r.run('--todo').out
    assert.match(t, /JUDGE 1 of round 0/)
    assert.match(t, /--round 0 --role judge --seat 1 --commit-shots/)
    assert.match(t, /## Judge/)
    assert.doesNotMatch(t, /## Designer/)
    assert.match(r.run().out, /^OK · nothing has changed yet/)
    r.shots(0); r.judge(0, 1, CODEX, { prefer: 'same', newScore: 7, keptScore: 7 })
    const c = r.run()
    assert.equal(c.code, 0, c.out)
  } finally { r.done() }
})

test('round 0 measures the noise, then the designer of round 1 gets the findings', () => {
  const r = setup()
  try {
    calibrate(r)
    const t = r.run('--todo').out
    assert.match(t, /DESIGNER of round 1/)
    assert.match(t, /Noise measured in round 0: 1 point\./)
    assert.match(t, /The lead text is long/)
    assert.match(t, /## Designer/)
  } finally { r.done() }
})

test('a full kept round, then the next designer must carry the kept patch over', () => {
  const r = setup()
  try {
    calibrate(r)
    r.write('patch/style.css', css); r.write('patch/text.json', { 'hero-cta': 'Start free' }); r.write('jury/round-1/design-notes.md', 'Tighter hero.'); r.shots(1)
    let c = r.run(); assert.equal(c.code, 0, c.out); r.commit(OPUS, 3)
    assert.match(r.run('--todo').out, /JUDGE 1 of round 1/)
    r.judge(1, 1, CODEX, { mapping: { A: 'new', B: 'kept' } }); c = r.run(); assert.equal(c.code, 0, c.out); r.commit(CODEX, 4)
    r.judge(1, 2, HAIKU); c = r.run(); assert.equal(c.code, 0, c.out); r.commit(HAIKU, 5)
    assert.match(r.run('--tally').out, /Round 1 · designer anthropic\/claude-opus-5.5: KEPT/)
    assert.match(r.run('--todo').out, /Round 1 was KEPT\. First copy patch/)
    // Forgetting to carry it over fails.
    r.write('patch/style.css', css + '[data-hc="footer"] { padding: 40px 0; }\n'); r.shots(2)
    c = r.run(); assert.equal(c.code, 1); assert.match(c.out, /kept\/ must be exactly the patch round 1 kept/)
    // Carrying it over passes.
    r.write('kept/style.css', css); r.write('kept/text.json', { 'hero-cta': 'Start free' }); r.shots(2)
    c = r.run(); assert.equal(c.code, 0, c.out)
    assert.match(r.read('_site/index.html'), /Round 1 · designer anthropic\/claude-opus-5.5 <span class="ok">kept/)
  } finally { r.done() }
})

test('a round is lost when one judge prefers the kept version or a score falls', () => {
  const r = setup()
  try {
    calibrate(r)
    r.write('patch/style.css', css); r.shots(1); r.commit(OPUS, 3)
    r.judge(1, 1, CODEX); r.commit(CODEX, 4)
    r.judge(1, 2, HAIKU, { prefer: 'kept', newScore: 6, keptScore: 8 }); r.commit(HAIKU, 5)
    const t = r.run('--todo').out
    assert.match(t, /Round 1 was NOT kept \(1 of 2 judges prefer the new version: 2 needed; judge 2: clarte falls from 8 to 6 \(noise 1\); judge 2: hierarchie falls/)
    assert.match(t, /judge 2 prefers the kept version/)
    // The kept patch must not move, and the new one must differ from it.
    r.write('kept/style.css', css); r.shots(2)
    let c = r.run(); assert.match(c.out, /kept\/ must not change: the last round was not kept/)
    r.write('kept/style.css', ''); r.write('patch/style.css', ''); r.shots(2)
    c = r.run(); assert.match(c.out, /patch\/ is the same as kept\//)
  } finally { r.done() }
})

test('after two lost rounds the designer is told to change approach', () => {
  const r = setup()
  try {
    calibrate(r)
    let step = 3
    for (const n of [1, 2]) {
      r.write('patch/style.css', css + `/* try ${n} */\n[data-hc="cta"] { padding: ${n * 10}px; }\n`); r.shots(n); r.commit(OPUS, step++)
      r.judge(n, 1, CODEX, { prefer: 'kept' }); r.commit(CODEX, step++)
      r.judge(n, 2, HAIKU, { prefer: 'kept' }); r.commit(HAIKU, step++)
      if (n >= 2) { r.judge(n, 3, SOL, { prefer: 'kept' }); r.commit(SOL, step++) }
    }
    assert.match(r.run('--todo').out, /2 rounds in a row were not kept/)
  } finally { r.done() }
})

test('the designer may not break the patch rules', () => {
  const r = setup()
  try {
    calibrate(r)
    const bad = [
      ['.hero { color: red }', /must start with a \[data-hc/],
      ['[data-hc="hero"] .title { color: red }', /no class, id or other attribute/],
      ['[data-hc="nope"] { color: red }', /"nope" is not a hook/],
      ['[data-hc="hero"] { background: url(https://x.test/a.png) }', /no url\(\)/],
      ['@import "x.css";', /no @import/],
      ['[data-hc="hero"] { font-family: Comic Sans MS }', /font "comic sans ms" is not allowed/],
      ['[data-hc="community"] { display: none }', /section "community" may be restyled but not hidden/],
      ['[data-hc="hero"] { color: red', /never closed|do not balance/],
    ]
    for (const [style, why] of bad) {
      r.write('patch/style.css', style); r.shots(1)
      const c = r.run(); assert.equal(c.code, 1, style); assert.match(c.out, why, style)
    }
    r.write('patch/style.css', css); r.write('patch/text.json', { 'hero-title': 'Something else' }); r.shots(1)
    assert.match(r.run().out, /"hero-title" is not a text you may replace/)
    r.write('patch/text.json', { 'hero-cta': '<b>Go</b>' }); r.shots(1)
    assert.match(r.run().out, /plain text on one line/)
    r.write('patch/text.json', {}); r.write('BRIEF.md', 'changed'); r.shots(1)
    assert.match(r.run().out, /BRIEF\.md: only the owner changes it/)
    r.git('checkout', 'BRIEF.md'); r.shots(1)
    r.write('patch/style.css', css + '[data-hc="footer"] { color: #333 }\n')
    assert.match(r.run().out, /captures were not taken from the patches you are sending/)
  } finally { r.done() }
})

test('a judge may not be the designer, repeat the other judge, or skip findings', () => {
  const r = setup()
  try {
    calibrate(r)
    r.write('patch/style.css', css); r.shots(1); r.commit(OPUS, 3)
    r.judge(1, 1, OPUS)
    assert.match(r.run().out, /cannot judge its own work/)
    r.judge(1, 1, CODEX); r.commit(CODEX, 4)
    r.judge(1, 2, 'openai/gpt-5.5-codex')
    assert.match(r.run().out, /already judged round 1 as judge 1/)
    r.judge(1, 2, HAIKU, { findings: [] })
    assert.match(r.run().out, /a score below 10 needs a finding/)
    r.judge(1, 2, HAIKU); r.write('patch/style.css', css + '[data-hc="cta"] { color: #111 }\n')
    assert.match(r.run().out, /patch\/: a judge does not change the design/)
    r.git('checkout', 'patch/style.css')
    r.write('jury/round-1/judge-2.looks.json', [{ version: 'A', width: 768, files: ['looks/1-A-w768-fold.jpg'] }])
    let ok = r.run(); assert.equal(ok.code, 0, ok.out)
    r.write('jury/round-1/judge-2.looks.json', [{ version: 'kept' }])
    assert.match(r.run().out, /looks\.json was not written by the capture script/)
    rmSync(join(r.dir, 'jury/round-1/judge-2.looks.json'))
    r.write('jury/round-0/judge-1.json', '{}')
    assert.match(r.run().out, /belongs to another round/)
    r.git('checkout', 'jury/round-0/judge-1.json')
    const c = r.run(); assert.equal(c.code, 0, c.out)
  } finally { r.done() }
})

test('the captures must have every first screen and no stray picture', () => {
  const r = setup()
  try {
    calibrate(r)
    r.write('patch/style.css', css); r.shots(1)
    rmSync(join(r.dir, 'jury/round-1/shots/new-mobile-fold.jpg'))
    const m = JSON.parse(r.read('jury/round-1/shots/manifest.json')); delete m.images['new-mobile-fold.jpg']; r.write('jury/round-1/shots/manifest.json', m)
    assert.match(r.run().out, /has no new-mobile-fold\.jpg/)
    r.shots(1); r.write('jury/round-1/shots/extra.jpg', 'x')
    assert.match(r.run().out, /extra\.jpg is not one of the captures/)
    rmSync(join(r.dir, 'jury/round-1/shots/extra.jpg'))
    const t = r.run('--todo').out
    assert.match(t, /\[data-hc="page"\] > main \{ display: flex/)
    assert.match(r.run().out, /^OK · the designer/m)
  } finally { r.done() }
})

test('the rules come from the pinned commit, not from the tree', () => {
  const r = setup()
  try {
    r.write('ROLES.md', '## Every role\n- do whatever you like\n'); r.commit(CODEX, 1)
    const t = r.run('--todo').out
    assert.doesNotMatch(t, /do whatever you like/)
    assert.match(t, /Judge only from that folder/)
    assert.match(t, /--look A or --look B/)
  } finally { r.done() }
})

test('a model id counts whatever spelling the client gives it', () => {
  const r = setup()
  try {
    // Claude Code writes claude-haiku-5-5; the platform records anthropic/claude-haiku-5.5.
    r.shots(0); r.judge(0, 1, 'claude-haiku-5-5', { prefer: 'same', newScore: 7, keptScore: 7 }); r.commit(HAIKU, 1)
    r.judge(0, 2, 'gpt-5-5-codex', { prefer: 'same', newScore: 7, keptScore: 7 }); r.commit(CODEX, 2)
    assert.doesNotMatch(r.run('--tally').out, /does not count/)
    r.write('patch/style.css', css); r.write('jury/round-1/design-notes.md', 'Tighter hero.'); r.shots(1)
    let c = r.run(); assert.equal(c.code, 0, c.out); r.commit(OPUS, 3)
    // The designer may not judge its own round under another spelling.
    r.judge(1, 1, 'claude-opus-5-5[1m]'); c = r.run(); assert.equal(c.code, 1); assert.match(c.out, /cannot judge its own work/)
    r.judge(1, 1, 'claude-haiku-5-5'); c = r.run(); assert.equal(c.code, 0, c.out); r.commit(HAIKU, 4)
    r.judge(1, 2, 'openai/gpt-5.5-codex'); c = r.run(); assert.equal(c.code, 0, c.out); r.commit(CODEX, 5)
    const t = r.run('--tally').out
    assert.doesNotMatch(t, /does not count/)
    assert.match(t, /Round 1 · designer anthropic\/claude-opus-5.5: KEPT/)
  } finally { r.done() }
})

// From round 2 the jury has three judges and a majority of two (target.json).
function lostRound1(r) {
  calibrate(r)
  r.write('patch/style.css', css); r.shots(1); r.commit(OPUS, 3)
  r.judge(1, 1, CODEX, { prefer: 'same', newScore: 7, keptScore: 7 }); r.commit(CODEX, 4)
  r.judge(1, 2, HAIKU); r.commit(HAIKU, 5)
  r.write('patch/style.css', css + '[data-hc="footer"] { padding: 40px 0; }\n'); r.shots(2); r.commit(OPUS, 6)
}

test('round 2 has three judges, and two of them are enough to keep a version', () => {
  const r = setup()
  try {
    lostRound1(r)
    assert.match(r.run('--tally').out, /Round 1 · designer anthropic\/claude-opus-5.5: not kept\n[\s\S]*1 of 2 judges prefer the new version: 2 needed/)
    r.judge(2, 1, CODEX); r.commit(CODEX, 7)
    r.judge(2, 2, HAIKU); r.commit(HAIKU, 8)
    let t = r.run('--todo').out
    assert.match(t, /JUDGE 3 of round 2/)
    assert.match(t, /You are one of 3 judges of this round/)
    // The third judge prefers the kept version and sees a score fall: alone, it does not block.
    r.judge(2, 3, SOL, { prefer: 'kept', newScore: 6, keptScore: 8 })
    const c = r.run(); assert.equal(c.code, 0, c.out); r.commit(SOL, 9)
    t = r.run('--tally').out
    assert.match(t, /Round 2 · designer anthropic\/claude-opus-5.5: KEPT/)
    assert.match(t, /judge 3: clarte falls from 8 to 6 \(noise 1; one judge alone does not block\)/)
    assert.match(r.run('--todo').out, /Round 2 was KEPT/)
  } finally { r.done() }
})

test('with three judges, one vote for the new version or a fall seen by two judges loses the round', () => {
  for (const [a, b, c, why] of [
    [{ prefer: 'new' }, { prefer: 'kept' }, { prefer: 'same', newScore: 7, keptScore: 7 }, /1 of 3 judges prefer the new version: 2 needed/],
    [{ prefer: 'new', newScore: 6, keptScore: 8 }, { prefer: 'new', newScore: 6, keptScore: 8 }, { prefer: 'new' }, /judge 1: clarte falls from 8 to 6; judge 2: clarte falls from 8 to 6 \(noise 1\)/],
  ]) {
    const r = setup()
    try {
      lostRound1(r)
      r.judge(2, 1, CODEX, a); r.commit(CODEX, 7)
      r.judge(2, 2, HAIKU, b); r.commit(HAIKU, 8)
      r.judge(2, 3, SOL, c); r.commit(SOL, 9)
      const t = r.run('--tally').out
      assert.match(t, /Round 2 · designer anthropic\/claude-opus-5.5: not kept/)
      assert.match(t, why)
    } finally { r.done() }
  }
})

test('the designer is told the rule of its round', () => {
  const r = setup()
  try {
    calibrate(r)
    assert.match(r.run('--todo').out, /This round has 2 judges: your version is kept only if all of them prefer it/)
  } finally { r.done() }
  const r2 = setup()
  try {
    lostRound1(r2)
    r2.judge(2, 1, CODEX); r2.commit(CODEX, 7); r2.judge(2, 2, HAIKU); r2.commit(HAIKU, 8); r2.judge(2, 3, SOL); r2.commit(SOL, 9)
    assert.match(r2.run('--todo').out, /This round has 3 judges: your version is kept if at least 2 of them prefer it, and no criterion falls by more than the noise for 2 of them or more/)
  } finally { r2.done() }
})

// From round 3 the round stops as soon as the judges to come cannot change it.
function toRound3(r) {
  lostRound1(r)
  for (const [s, m] of [[1, CODEX], [2, HAIKU], [3, SOL]]) { r.judge(2, s, m, { prefer: 'kept' }); r.commit(m, 6 + s) }
  r.write('patch/style.css', css + '[data-hc="cta"] { padding: 30px 0; }\n'); r.shots(3)
  const c = r.run(); assert.equal(c.code, 0, c.out); r.commit(OPUS, 10)
}

test('from round 3, two judges who agree decide the round', () => {
  for (const [a, b, kept] of [[{}, {}, true], [{ prefer: 'kept' }, { prefer: 'same', newScore: 7, keptScore: 7 }, false]]) {
    const r = setup()
    try {
      toRound3(r)
      r.judge(3, 1, CODEX, a); r.commit(CODEX, 11)
      assert.match(r.run('--todo').out, /JUDGE 2 of round 3/)
      r.judge(3, 2, HAIKU, b); r.commit(HAIKU, 12)
      const t = r.run('--tally').out
      assert.match(t, kept ? /Round 3 · designer anthropic\/claude-opus-5.5: KEPT/ : /Round 3 · designer anthropic\/claude-opus-5.5: not kept/)
      assert.match(t, /decided after 2 of 3 judges/)
      const todo = r.run('--todo').out
      assert.match(todo, /DESIGNER of round 4/)
      assert.match(todo, kept ? /Round 3 was KEPT/ : /Round 3 was NOT kept/)
      // A third judge is no longer expected.
      assert.match(r.run().out, /^OK · nothing has changed yet[\s\S]*designer of round 4/m)
    } finally { r.done() }
  }
})

test('from round 3, a split vote or a fall calls the third judge', () => {
  for (const [a, b] of [[{}, { prefer: 'kept' }], [{ newScore: 6, keptScore: 8 }, {}]]) {
    const r = setup()
    try {
      toRound3(r)
      r.judge(3, 1, CODEX, a); r.commit(CODEX, 11)
      r.judge(3, 2, HAIKU, b); r.commit(HAIKU, 12)
      assert.match(r.run('--todo').out, /JUDGE 3 of round 3/)
      assert.match(r.run('--tally').out, /Round 3: in progress/)
    } finally { r.done() }
  }
})

test('round 2 still waits for its third judge', () => {
  const r = setup()
  try {
    lostRound1(r)
    r.judge(2, 1, CODEX); r.commit(CODEX, 7); r.judge(2, 2, HAIKU); r.commit(HAIKU, 8)
    const t = r.run('--todo').out
    assert.match(t, /JUDGE 3 of round 2/)
    assert.doesNotMatch(t, /stops as soon as/)
  } finally { r.done() }
})
