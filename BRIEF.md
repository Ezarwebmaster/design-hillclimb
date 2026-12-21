# Design brief: the LLM TimeMachine landing page

Every judge receives this file word for word, next to two captures of the same page, in folders `A` and `B`. Usually one is the version in use and the other a proposed new design; they may be very different pages. You are not told which is which. Other judges answer on their own and you will never see their answers. The designer reads it too.

This is a review, not an implementation task. A judge creates, edits and deletes no file except the one verdict file its instructions name.

## Product

LLM TimeMachine (llmtimemachine.com) freezes a prompt into a "capsule" and runs it on many AI models, now and in the future, so anyone can compare how models answer the same question over time: text, cost, speed. Visitors are developers, researchers and curious people who follow AI models. This page is the public home page, seen by a visitor who is not signed in. Its job: make the idea clear in a few seconds, make the product look worth trying, and lead the visitor to try it (Get started) or look at a real capsule.

## Evidence

`manifest.json` lists the pictures. Each folder holds two views, desktop (1280 px wide) and mobile (390 px wide):

- `desktop-fold.jpg` and `mobile-fold.jpg`: the first screen, what a visitor sees before scrolling. Judge Clarity and Hierarchy on these first.
- `desktop-1.jpg`, `desktop-2.jpg`… and `mobile-1.jpg`…: the whole page from top to bottom, in slices.

Open every picture, and compare the same view side by side. The two versions may not have the same number of slices: a page can get shorter or longer.

You may also look closer at either version with the `--look` command your instructions give: another width, one element up close, an element under the mouse, or where keyboard focus lands. Its pictures go to `looks/`. A defect you saw only there is as valid as any other: say so in `where`.

The pictures are still: animation and scrolling effects do not show. Judge what you see.

## Criteria

Score each criterion from 0 to 10, for A and for B.

1. **Clarity** (`clarte`). A first-time visitor understands what the site does and what to click within five seconds. Every element must earn its place: name any element that does not help the visitor, even if it is well made.
2. **Hierarchy** (`hierarchie`). The eye goes to the headline, then the main button, then the rest, in that order. Sizes, weights, contrast and spacing say what matters most.
3. **Craft** (`mise_en_page`). Alignment, spacing rhythm, typography, consistent sizes, radii and borders, the quality of details; nothing clipped, overlapping, cramped or half visible, on desktop and on mobile.
4. **Trust** (`confiance`). The page looks serious and credible: nothing cheap, broken, unfinished or gimmicky.
5. **Distinction** (`distinction`). The page has a visual idea of its own and looks made in late 2026 by a strong design team, not assembled from a 2023-2024 SaaS template.

Then give an **overall** score from 0 to 10 for each version: which page would you rather ship today as the home page of this product, for the visitors above.

## Rubric

Use whole numbers.

For Clarity, Hierarchy, Craft and Trust:

- **10**: you cannot name a concrete defect for this criterion that the images show.
- **8–9**: only minor polish defects.
- **5–7**: noticeable defects a careful visitor would hit in normal use.
- **2–4**: defects that defeat the criterion's purpose in common cases.
- **0–1**: the criterion fails broadly.

For Distinction:

- **9–10**: memorable. One clear visual idea of its own (type, composition, the way the product itself is shown) carried through the whole page with confidence; it would hold its own among the best product pages of late 2026.
- **7–8**: a distinct point of view, executed with care, with a few parts that fall back to the generic.
- **5–6**: clean and competent but generic: swap the logo and it could be any AI or SaaS product.
- **3–4**: the 2023-2024 template look: a two-column hero on a pastel gradient with blurred blobs, a grid of icon tiles in tinted squares, a fake terminal with three dots, alternating white and grey bands.
- **0–2**: dated or amateur.

Novelty alone is not distinction, and a familiar layout done with real care is not a template. A bold page that is hard to read, looks broken or hides what the product does must lose points on Clarity, Craft or Trust, and the overall score weighs the whole page. Do not prefer a version because it looks like what such pages usually look like, nor because it is different.

Any score below 10 must be justified by at least one finding for that version and that criterion.

## Settled decisions

These are deliberate. Do not deduct for them and do not propose reversing them. If the images show one carried out badly, that is a defect.

- The brand colour is teal (#0D9488) and the logo is the hourglass. Teal stays the brand's accent; the palette around it is open, light or dark.
- The page is in English, and the big headline of the hero keeps its words: "Freeze a prompt. Replay it across every model — and across time." Its line breaks and styling are open.
- The navigation keeps its links: How it works, Live demo, Features, Blog, Docs, Sign in. The main action is "Get started".
- Every piece of information stays on the page: the community capsules, how it works, the live demo, the features, the own-key section, the final call to action, the footer. Sections may be merged, reordered, re-laid out and rewritten, and the page may be shorter.
- The capsules, models, prices and dates shown are real data: judge how they are presented, not what they say.
- The fonts may be any of the climb's set (Inter, Manrope, JetBrains Mono, Geist, Geist Mono, Space Grotesk, Bricolage Grotesque, Instrument Serif, Fraunces, Source Serif 4).

Anything not listed is open.

## Judge output

Write one JSON file, at the path your instructions give, with exactly these keys:

```json
{
  "seat": 1,
  "model": "the exact id of the model you are running on",
  "scores": {
    "A": { "clarte": 0, "hierarchie": 0, "mise_en_page": 0, "confiance": 0, "distinction": 0, "overall": 0 },
    "B": { "clarte": 0, "hierarchie": 0, "mise_en_page": 0, "confiance": 0, "distinction": 0, "overall": 0 }
  },
  "better": { "clarte": "A | B | same", "hierarchie": "A | B | same", "mise_en_page": "A | B | same", "confiance": "A | B | same", "distinction": "A | B | same", "overall": "A | B | same" },
  "why": "one or two sentences on the overall choice",
  "verdict": "one sentence, in plain words, on the version you prefer (or on the page, if they are the same)",
  "findings": [
    { "version": "A | B", "criterion": "clarte | hierarchie | mise_en_page | confiance | distinction", "severity": "high | medium | low", "where": "file and where in the image", "defect": "what is wrong, concretely", "fix": "a concrete design change that would remove it" }
  ],
  "regressions": [
    { "worse_in": "A | B", "where": "file and where in the image", "what": "something that works in one version and is broken or worse in the other" }
  ],
  "strengths": ["up to three things that already work well and must be kept"]
}
```

- Answer `same` when you cannot name a concrete difference that matters to the visitor. If the two versions look identical, say `same` everywhere.
- Findings describe what the images show, not guesses about code. One defect per finding. A Distinction finding names what makes the page generic or dated, and where.
