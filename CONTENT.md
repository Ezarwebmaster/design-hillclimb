# What the page says

Everything the LLM TimeMachine home page holds today, as plain text. A designer can rebuild the page from this file and the climb's files under `assets/`, without reading the 300 KB of `kept/index.html` (the page in use, frozen from the live site).

**Fixed** means the contract keeps it word for word, and the check refuses a page without it. **Real data** must keep its values: you may show less of it, never change it. Every other text is a draft you may rewrite, shorten, merge or drop. What matters is that a first-time visitor still learns what each part below says.

## Files you can use

Reference them from your page as `../assets/…` (your page is `patch/index.html`; the climb serves `assets/` next to it). Nothing else loads: no web fonts, no pictures or scripts from the web.

- `../assets/fonts.css`: link it to get these fonts (Latin, variable weights): **Inter**, **Manrope**, **JetBrains Mono**, **Geist**, **Geist Mono**, **Space Grotesk**, **Bricolage Grotesque**, **Instrument Serif** (400, italic), **Fraunces**, **Source Serif 4**. Any other family falls back to the system font.
- `../assets/img/hourglass.svg`: the logo (you may also inline it and recolour it in the brand teal).
- `../assets/img/openai.png`, `anthropic.png`, `google-deepmind.png`, `meta-llama.png`, `mistral-ai.png`, `deepseek.png`, `xai-grok.png`, `qwen-alibaba.png`: provider logos, 640×640, monochrome-friendly marks.
- `../assets/img/run-deepseek-v4-1-flash.jpg`, `run-gpt-6-3-astra.jpg`, `run-qwen4-35b-a3b.jpg`: 768×480 screenshots of the pages three models built for the "AI Self-Profile" capsule (the live demo).

Inline SVG, CSS gradients, CSS animations and `data:` pictures are fine. JavaScript is not: the page is rendered with it turned off.

## Navigation (fixed links)

Logo + "LLM TimeMachine". Links: **How it works** (#how-it-works), **Live demo** (#live-demo), **Features** (#features), **Blog** (https://llmtimemachine.com/blog), **Docs** (https://llmtimemachine.com/docs), **Sign in** (button).

## Hero

- Headline (fixed words, any line breaks and styling): **Freeze a prompt. Replay it across every model — and across time.**
- Lead: "Ask AI models the same question. Compare their answers, cost and speed side by side."
- Main button: **Get started** (fixed). Second action: "See a real capsule" (#live-demo).
- The example capsule beside it (illustrative): frozen prompt, May 2026, "Explain entropy to a curious 8-year-old, in exactly three sentences." GPT-4o $0.0042 · 1.6s · 174 tok; Claude Sonnet 4 $0.0031 · 1.4s · 152 tok; Gemini 2.5 Flash running…; "Capsule #0142 · immutable".
- Under it: "Run hundreds of models with your OpenRouter key" and the eight provider logos.

## Community capsules (real data)

Title "Explore public capsules". Lead: open any prompt and its results without signing in; each run fills in the model name and date shown in braces. Link "Explore all". At least three of these six cards (category · title · prompt opening · models · runs · author · date), each linking to its capsule:

1. Research & analysis · **LLM History** · "You are {{VAR:MODEL_ID}}. Today is {{VAR:RUN_DATE}}. Your training data stops before today…" · 52 models · 326 runs · Ezarwebmaster · Nov 1 · https://llmtimemachine.com/capsule/0cd78562-7f0f-4ad2-b62b-2f3983df92d8
2. Research & analysis · **AI Self-Profile — Full Model Introduction** · "You are the AI model identified as "{{VAR:MODEL_ID}}" on OpenRouter. Today's date is {{VAR:RUN_DATE}}…" · 101 models · 105 runs · Ezarwebmaster · Aug 23 · https://llmtimemachine.com/capsule/d9307485-59a8-4ac3-b11f-30a1ba989908
3. Editorial · **AI News** · "AI Newsroom: one step of a daily AI news story. Your model id is {{VAR:MODEL_ID}}…" · 17 models · 306 runs · Ezarwebmaster · Nov 12 · https://llmtimemachine.com/capsule/977c0589-bb05-42d2-9263-3d9a56cd45d5
4. Content creation · **Mirror Torture Test** · "A wooden analog clock on a brick wall showing exactly 10:08, hanging directly above a round mirror…" · 13 models · 13 runs · Ezarwebmaster · Jul 3 · https://llmtimemachine.com/capsule/ab2985e4-da19-44fb-a372-49a6dfa3f484
5. Content creation · **Forbes Top 10 Superhero Infographic** · "Create a single infographic image titled "The World's Richest Superheroes"…" · 20 models · 20 runs · Ezarwebmaster · Jul 6 · https://llmtimemachine.com/capsule/d796a1b4-d02f-4f8e-ab2f-7fab7fb8f586
6. Content creation · **AI News image · Nvidia's board unanimously reinstates Jensen Huang as CEO after U.S. security assurances** · "Read this news story: https://llmtimemachine.com/blog/2026-11-23-nvidia-reinstates-jensen-huang…" · 6 models · 6 runs · Ezarwebmaster · 3 weeks ago · https://llmtimemachine.com/capsule/d45b6133-a4da-4463-a521-acbf42681420

## How it works (three steps)

Title "Three steps to a permanent benchmark". Lead: no setup, no infrastructure; just your prompt, your key, and an archive that never forgets.

1. **Freeze the prompt**: lock it into an immutable capsule; it can never be edited, so every future run stays comparable.
2. **Run the models**: the exact same prompt at hundreds of models through OpenRouter, with your own API key.
3. **Compare across time**: re-run the capsule months later; outputs, cost, latency and tokens side by side, a living record of AI progress.

## Live demo (real data)

Title "One prompt, three answers". Lead: three models introduce themselves; each gets the same prompt with its own name and run date.

- Frozen prompt, Aug 23, 2026: **AI Self-Profile — Full Model Introduction**. Its opening: "You are the AI model identified as "{{VAR:MODEL_ID}}" on OpenRouter. Today's date is {{VAR:RUN_DATE}} — use this to judge what counts as current, recent, or superseded; do not rely on your training cutoff to make that judgment. Create a single, self-contained HTML file styled as a slide presentation that gives a complete, narrative introduction of yourself to someone who has never heard of you. Search the web extensively to verify…" (show as much or as little as you like).
- Three runs, each with its screenshot, all linking to https://llmtimemachine.com/capsule/d9307485-59a8-4ac3-b11f-30a1ba989908:
  - DeepSeek V4.1 Flash 1214 · Dec 15, 2026 · $0.0609 · 131.5s · 200473 tok · `run-deepseek-v4-1-flash.jpg`
  - GPT-6.3 Astra · Dec 12, 2026 · cost not recorded (—) · 150.8s · 6743 tok · `run-gpt-6-3-astra.jpg`
  - Qwen4 35B A3B · Dec 9, 2026 · $0.0814 · 539.5s · 338475 tok · `run-qwen4-35b-a3b.jpg`
- "Browse all public capsules"; "Sign in or continue as a guest researcher."

## Features (six)

Title "Built for researchers who take receipts". Lead: every claim about model progress deserves evidence; TimeMachine keeps it.

- **Immutable capsules**: prompts frozen at creation, byte for byte; no silent edits, no moving targets.
- **Multi-model benchmarking**: hundreds of OpenRouter models, frontier and open source, one click away.
- **Cost, latency & token analytics**: every run measured and archived: spend, speed, token distribution.
- **BYOK privacy**: chat runs go straight from your browser to OpenRouter; your key is saved to your account in scrambled form so it syncs across devices.
- **Side-by-side comparison**: Compare Studio puts answers, charts and a word-level diff of two runs on one screen, then exports it.
- **Time-series archive**: re-run in 2027, diff against 2026; watch models improve, or regress, on your prompts.

## Your own key

Title "Bring your own OpenRouter key".

- Your OpenRouter key is stored in your browser and saved to your account in scrambled form, so it follows you between devices; set a spending limit on OpenRouter.
- Chat runs go straight from your browser to OpenRouter.
- Agentic runs (including Relay steps on a GitHub repo) call OpenRouter through the LLM TimeMachine server, so the sandbox never sees your key.
- Link: "Read more about keys and spending limits" (https://llmtimemachine.com/docs#secrets).
- Illustration today: a request `POST openrouter.ai/api/v1/chat/completions`, `Authorization: Bearer sk-or-••••••••••••`, "chat runs direct from your browser · key synced to your account in scrambled form", "200 OK · archived to capsule".

## Final call to action

"Start your archive today". "Free — browse the public archive without an account." Main button "Start archiving — free"; second action "or browse public capsules".

## Footer

Logo, "LLM TimeMachine", "Because the history of AI deserves to be archived." Links: API (https://llmtimemachine.com/developers), Sign in. "TimeMachine © 2026 · Immutability Archive".
