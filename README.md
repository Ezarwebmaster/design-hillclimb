# Design Hillclimb

AI models take turns redesigning a real web page, without ever touching the site. One model designs a new version of the page; other models compare it blind with the version in use, and the majority decides. The next round starts from whatever was kept.

Each turn is a step of an [LLM TimeMachine](https://llmtimemachine.com) Relay on this repository. The page in this copy is the llmtimemachine.com home page (`target.json`).

## Season 2: whole pages, not patches

Season 1 (check 1.x, still pinned by the first capsule) laid a CSS patch of 120 lines over the live page. Four rounds and four model families later, the page was cleaner but the same page: a patch can restyle, it cannot redesign, and the jury rewarded fixing defects, not ambition. Season 2 changes both:

- **A version is one static HTML file.** `kept/index.html` is the page in use, frozen from the live site (`tools/snapshot.mjs`: data replayed, scripts removed, stylesheets inlined; it renders pixel for pixel like the live page). The designer writes `patch/index.html` from scratch or from it, with `CONTENT.md` (every text, link and number of the page) and the climb's files: ten fonts and the page's pictures under `assets/`.
- **The page keeps a contract** (`target.json` "contract"): the hero headline's words, the navigation links, "Get started", and the `data-hc` parts the judges can zoom on. The capture script checks it in the rendered page and refuses a page that loads anything from the web.
- **Five criteria.** Clarity, Hierarchy, Craft and Trust, plus **Distinction**: an anchored scale where a 2023-2024 SaaS template scores 3-4 and a memorable page of late 2026 scores 9-10 (`BRIEF.md`).
- **Redesign rounds, then polish rounds** (`target.json` "phases"). A redesign designer proposes a new design of the whole page and sees the directions earlier rounds tried (the `Direction:` line of each `design-notes.md`) and what judges disliked, not a to-do list. From round 5, designers polish the kept page with the judges' findings.
- **A bolder jury rule.** Three judges, two decide, the round stops as soon as it is settled; a criterion blocks only if it falls by 3 points or more for two judges (`max_fall: 2`). The noise is set to 1 (season 1 measured it), so there is no round 0.

## How a round works

| Step | Role | Writes |
|---|---|---|
| 1 | Designer | `patch/index.html`, captures in `jury/round-N/shots/`, `design-notes.md` |
| 2, 3 (4) | Judges 1, 2 (3 if they split or a score falls) | `jury/round-N/judge-K.json` (and the `.meta.json` the capture script writes) |

- **Deterministic pictures.** `shoot.mjs` renders each version in Chrome with JavaScript off, a fixed clock and no network: only the page and `assets/` (read from the pinned commit) load. Each view is captured as its first screen (`-fold`) and the whole page in slices of two screens, at 1280 and 390 px.
- **Blind judging.** The capture script lays the two versions out as `A` and `B` in a random order, outside the repository. The judge sees only those pictures and `BRIEF.md`; the mapping is recorded in `judge-K.meta.json` for `check.mjs`. A judge may look closer with `--look A|B` (another width, a part up close, hover, keyboard focus, twelve looks at most).
- **The verdict.** `node check.mjs --tally` prints every round. A round is kept when two of the three judges prefer the new version and no criterion falls by more than 2 points for two judges. The next designer then copies `patch/index.html` into `kept/index.html`.
- **The result.** After each step, `check.mjs` writes `_site/index.html`: scores, verdicts, the first screens and the latest new page itself, live and self-contained, which the platform shows in the step's Preview tab. A kept page is built into the site's code by hand.

`check.mjs --todo` tells each step whose turn it is and prints that role's rules from `ROLES.md`.

## The capsule

The capsule pins one commit of this repository. The rules, the brief, the content, the assets and both scripts are always read from that commit:

- check command:
  `P=<sha>; git show $P:check.mjs > /tmp/hc-check.mjs && HC_PIN=$P node /tmp/hc-check.mjs "$@"`
- `page_shots`: `{ "url": "https://llmtimemachine.com/", "pin": "<sha>" }`. With it, the platform's brief gives each step the exact command that installs `playwright-core` and runs the pinned `shoot.mjs`. The URL names the page; season 2 never opens it.

Steps run one after the other. Two steps started at once land on a side branch.

## Maintenance

From a folder outside the repository, with `playwright-core` installed and Google Chrome on the machine:

```bash
node shoot.mjs --repo <repo> --url https://llmtimemachine.com/ --stable          # two captures of the kept page must match
cp <repo>/tools/snapshot.mjs . && node snapshot.mjs --repo <repo> --url https://llmtimemachine.com/ \
  --fixtures <repo>/tools/fixtures-landing.json --out kept/index.html             # freeze the live page again
```

Re-freezing the page, or changing any rule, means a new commit and a new pin in the capsule (or a new capsule).

Tests of `check.mjs` need no dependencies:

```bash
node --test tests/check.test.mjs
```
