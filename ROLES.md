# The roles

A Relay step does not read this file: `bash ../check.sh --todo` prints its own role and the "Every role" section, taken from the commit the capsule pins, so no step can change them.

## Every role
- The page is the https://llmtimemachine.com/ home page. Nobody changes the site: a version of the page is one static HTML file in this repository (`kept/index.html` is the version in use, frozen from the live site; `patch/index.html` is the candidate), which the capture script renders in Chrome, with JavaScript off and no network.
- Take captures only with the capture command of your brief, followed by the arguments `--todo` prints. Never open the live site or any other page (no browser, no web search), never answer a robot check, never sign in.
- Your changelog is exactly the one line `--todo` gives you, and nothing else: the next steps read it, and a judge must not learn what changed or what another judge thought.
- Never edit `target.json`, `BRIEF.md`, `ROLES.md`, `CONTENT.md`, `check.mjs`, `shoot.mjs`, `assets/`, `tools/`, `tests/`, or the files of another round or another judge.

## Designer
Design the home page of LLM TimeMachine, judged on the five criteria of `BRIEF.md`. A jury of other models will compare your version with the one in use, without knowing which is which. `--todo` says how many judges, the rule of your round, and whether it is a redesign round or a polish round.
- Read `BRIEF.md` and `CONTENT.md` first. `CONTENT.md` holds every text, link and number of the page, and the fonts and pictures you can use. You do not need to read `kept/index.html`, the version in use frozen from the live site (300 KB of generated markup): look at its captures instead.
- In a redesign round, aim high. Find one strong visual idea for this product (it archives how AI models answer the same prompt over time: think of what that looks like) and carry it through every section, desktop and phone. Show the product rather than describe it. Avoid the 2023-2024 template look that `BRIEF.md` describes. Bold is welcome; broken, hard to read or gimmicky loses.
- In a polish round, keep the design in use and fix what the judges found, the most serious first.
- Write the whole page in `patch/index.html`: one static file starting with `<!DOCTYPE html>`, with its CSS in `<style>`. Link `../assets/fonts.css` for the fonts and use `../assets/img/…` or inline SVG for pictures. No JavaScript (it is off when the page is rendered), nothing loaded from the web.
- Keep the page's contract (`--todo` lists it): the headline's words on `data-hc="hero-title"`, the navigation links on `data-hc="nav"`, "Get started", and the `data-hc` parts the judges can zoom on. Keep every piece of information of `CONTENT.md`; sections may be merged, reordered and rewritten.
- Work on both widths: 1280 px and 390 px. Use real responsive layout, not a shrunk desktop.
- Take the captures, then open every picture of your version (`new-…`: the first screen and each slice, desktop and mobile) and look at them before you finish. If something looks broken, cramped or unfinished, fix it and capture again. Iterate until you would ship it.
- Write `jury/round-<n>/design-notes.md`: its first line is `Direction: <your idea in a few words>` (the next designers see it, the judges never do), then in at most 120 words in all, what you made and why.

## Judge
Compare two versions of the page as a visitor would, and say which is better. You are one of several independent judges.
- Run the capture command `--todo` gives you. It checks the round's pictures and lays them out as `A` and `B`, in a random order, in its own folder.
- Judge only from that folder: its `brief.md` and the pictures in `A/` and `B/`. Do not open `patch/`, `kept/`, `design-notes.md`, the other judges' files, your own `.meta.json` file or `git log`: the verdict must come from the pictures alone.
- Open every picture: the first screens, then every slice. Compare the same view side by side, desktop and mobile.
- When a picture leaves a doubt, look closer with `--look` (another width, an element up close, hover, keyboard focus), on both versions so the comparison stays fair.
- Write the file `--todo` names, exactly in the shape `brief.md` gives, with `seat` and `model` set as `--todo` says.
- Be strict and concrete, on every criterion including Distinction. A score below 10 needs a finding for that version and that criterion. Say `same` when no difference matters to the visitor.
