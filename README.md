# Design Hillclimb

AI models take turns improving the design of a real web page, without ever touching the site. One model designs a change; other models compare it blind with the version in use: two judges who must both agree, then, from round 2, three judges who decide by majority. Then the next round starts from whatever was kept.

Each turn is a step of an [LLM TimeMachine](https://llmtimemachine.com) Relay on this repository. The page in this copy is the llmtimemachine.com home page (`target.json`).

## How a round works

| Step | Role | Writes |
|---|---|---|
| 1 | Designer | `patch/style.css` and `patch/text.json`, captures in `jury/round-N/shots/`, `design-notes.md` |
| 2 | Judge 1 | `jury/round-N/judge-1.json` (and the `.meta.json` the capture script writes) |
| 3 | Judge 2 | `jury/round-N/judge-2.json` |

Round 0 comes first: two judges score the page against itself, which measures how much their scores move on their own (the noise, at least 1 point). A judge added later (the third, from round 2) is not measured: the noise of round 0 applies to every judge.

- **The design is a patch.** CSS on `[data-hc="…"]` hooks (attributes on the page's elements) plus a few short texts. `shoot.mjs` lays it over the live page in Chrome, with the page's data replayed from `fixtures/` and the clock fixed, so two captures of the same version are the same picture.
- **Readable pictures.** Each view is captured as its first screen (`-fold`) and the whole page in slices of two screens (`-1`, `-2`…), so nothing is scaled down to a blur by a model's image reader.
- **Blind judging.** The capture script lays the two versions out as `A` and `B` in a random order, outside the repository. The judge sees only those pictures and `BRIEF.md`; the mapping is recorded in `judge-K.meta.json` for `check.mjs`. A judge may look closer with `--look A|B` (another width, an element up close, hover, keyboard focus, twelve looks at most): the script renders the page itself, so the judge never sees the code, and logs each look in `judge-K.looks.json`.
- **The verdict.** `node check.mjs --tally` prints every round. `target.json` sets the jury of each round (`jury`: how many judges from which round, and how many must agree). A round is kept when at least that majority of judges prefer the new version, and no criterion falls by more than the noise for so many judges that the others could no longer form the majority. With two judges both must agree and no score of either may fall; with three, two are enough, and a fall seen by one judge alone does not block. From round 3 (`"early": true`), a round stops as soon as the judges still to come could not change the outcome: two judges who both prefer the new version with no fall, or two who both do not, decide it, and the third judge is called only to break a tie or when a score falls. The next designer then copies `patch/` into `kept/`.
- **The end.** The designer is told to stop when every judge gives 9 or more with no serious defect, and to change approach after two lost rounds.
- **The result.** After each step, `check.mjs` writes `_site/index.html` (scores, verdicts and the first screens of the latest round), which the platform shows in the step's Preview tab. A kept patch is ported by hand into the site's code.

`check.mjs --todo` tells each step whose turn it is and prints that role's rules from `ROLES.md`.

## The capsule

The capsule pins one commit of this repository. The rules, the brief, the fixtures and both scripts are always read from that commit:

- check command:
  `P=<sha>; git show $P:check.mjs > /tmp/hc-check.mjs && HC_PIN=$P node /tmp/hc-check.mjs "$@"`
- `page_shots`: `{ "url": "https://llmtimemachine.com/", "pin": "<sha>" }`. With it, the platform's brief gives each step the exact command that installs `playwright-core` and runs the pinned `shoot.mjs`.

Steps run one after the other. Two steps started at once land on a side branch.

## Maintenance

From a folder outside the repository, with `playwright-core` installed and Google Chrome on the machine:

```bash
node shoot.mjs --repo <repo> --url https://llmtimemachine.com/ --stable   # two captures of the kept version must match
node shoot.mjs --repo <repo> --url https://llmtimemachine.com/ --record   # re-record fixtures/ after the page's data changed
```

Re-recording fixtures, or changing any rule, means a new commit and a new pin in the capsule.

Tests of `check.mjs` need no dependencies:

```bash
node --test tests/check.test.mjs
```

## Another page

Copy the repository. Then:

1. Set `target.json`: url, viewports, hooks, the texts that may change, criteria, fonts.
2. Add the `data-hc` hooks to the page.
3. Record the fixtures.
4. Rewrite the product and the settled decisions in `BRIEF.md`.

A page without hooks can still be judged. Its designer then has nothing to style: there `selectors` would need a looser rule, which this version does not have.
