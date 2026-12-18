# The roles

A Relay step does not read this file: `bash ../check.sh --todo` prints its own role and the "Every role" section, taken from the commit the capsule pins, so no step can change them.

## Every role
- The page is the real https://llmtimemachine.com/ home page. Nobody changes the site: a design is a CSS patch (`patch/style.css`) and a few replaced texts (`patch/text.json`) that the capture script lays over the real page.
- Take captures only with the capture command of your brief, followed by the arguments `--todo` prints. Never open the page another way (no browser, no web search), never answer a robot check, never sign in.
- Your changelog is exactly the one line `--todo` gives you, and nothing else: the next steps read it, and a judge must not learn what changed or what another judge thought.
- Never edit `target.json`, `BRIEF.md`, `ROLES.md`, `check.mjs`, `shoot.mjs`, `fixtures/`, or the files of another round or another judge.

## Designer
Make the page better for a first-time visitor, judged on the four criteria of `BRIEF.md`. A jury of other models (two or three; `--todo` says how many and the rule of your round) will compare your version with the kept one, without knowing which is which. Your version is kept only if enough judges prefer it and no score falls for too many of them.
- Start where `--todo` says: it tells you whether the last round was kept, and what to copy first.
- Read the judges' findings that `--todo` lists, and fix what they agree on first, then the most serious defects.
- Make one coherent change, not a pile of small ones. Removing or simplifying is often better than adding.
- Style only through `[data-hc="…"]` selectors (the hooks `--todo` lists), optionally followed by element names, combinators and pseudo-classes: no classes, no ids, no other attributes.
- Replace only the short texts `--todo` lists, in `patch/text.json` (`{ "hook": "new text" }`). The hero headline keeps its words.
- Keep the settled decisions of `BRIEF.md`: teal and the hourglass logo, Manrope and Inter, every section, the navigation links.
- Take the captures, then open every picture of your version (`new-…`: the first screen and each slice, desktop and mobile) and look at them before you finish. If something looks broken, fix it and capture again.
- Write in `jury/round-<n>/design-notes.md`, in at most 120 words, what you changed and why. The judges are told not to read it.

## Judge
Compare two versions of the page as a visitor would, and say which is better. You are one of several independent judges.
- Run the capture command `--todo` gives you. It checks the round's pictures and lays them out as `A` and `B`, in a random order, in its own folder.
- Judge only from that folder: its `brief.md` and the pictures in `A/` and `B/`. Do not open `patch/`, `kept/`, `design-notes.md`, the other judges' files, your own `.meta.json` file or `git log`: the verdict must come from the pictures alone.
- Open every picture: the first screens, then every slice. Compare the same view side by side, desktop and mobile.
- When a picture leaves a doubt, look closer with `--look` (another width, an element up close, hover, keyboard focus), on both versions so the comparison stays fair.
- Write the file `--todo` names, exactly in the shape `brief.md` gives, with `seat` and `model` set as `--todo` says.
- Be strict and concrete. A score below 10 needs a finding for that version and that criterion. Say `same` when no difference matters to the visitor.
