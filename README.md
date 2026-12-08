# Lumora Connect AI sales agent (demo)

A working prototype of a conversational AI sales agent for a home internet, mobile and TV provider. "Lumora Connect" is a fictional brand; all plans and prices are invented for the demo.

**What it does**

- **Sells like a person.** Max, the AI agent, greets shoppers, asks a few qualifying questions, recommends a plan, handles objections and asks for the sale.
- **Guided buttons.** Almost every reply ends with 2 to 4 tappable quick replies, so shoppers can steer without typing.
- **Stays on topic.** It only talks about Lumora products, pricing, offers, switching and sign-up, and politely steers anything else back.
- **Does the math.** Every price comes from a pricing engine (`src/catalog.js`), never from the AI's head: monthly price, bundle savings, year 1 vs year 2 totals, and savings vs the shopper's current bill.
- **Upsells on its own.** It proactively shows plan cards (best pick plus an alternative) and uses offers only when they help close, within fixed limits.
- **Hands off cleanly.** Typing "agent" (or asking for a person) moves the chat to a human rep with an AI-written handoff summary, so the customer never repeats themselves. Reps can also ask Max questions about the customer or have it draft a reply.

## The screens

| URL | What it is |
|---|---|
| `/` | Demo website with the chat bubble (the website plugin) |
| `/mobile.html` | Mobile app preview: the same chat inside an app web view |
| `/agent.html` | Sales console for human reps: queue, live chat, handoff summary, "Ask Max" |
| `/demo.html` | Customer phone and rep console side by side, for presenting |

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm start          # http://localhost:3000/demo.html
```

To use the real AI, sign in to the Claude API first, then start the server:

```bash
ant auth login     # or: export ANTHROPIC_API_KEY=sk-ant-...
npm start
```

Without credentials the server runs in **demo mode**: scripted replies that use the same pricing engine and screens, so you can click through everything. Force it with `npm run demo`.

Settings (environment variables): `PORT` (default 3000), `AGENT_NAME` (default Sam), `CLAUDE_MODEL` (default `claude-opus-5-5`), `CLAUDE_EFFORT` (default `low` for fast chat replies), `DEMO_MODE=1`.

## Free live-AI version (Claude artifact)

`artifact/` holds a single-page version of the demo (customer phone and rep console side by side) that runs as a Claude artifact and asks Claude through the artifact runtime, so it uses the viewer's own Claude plan instead of a paid API key. It shares the pricing engine: `node artifact/build.mjs` inlines `src/catalog.js` into `artifact/index.html`. It uses the fastest model tier for snappy replies.

## Add it to a website or app

Website: one line before `</body>`:

```html
<script src="https://YOUR-SERVER/embed.js" async></script>
```

Mobile app: open `https://YOUR-SERVER/widget.html?channel=mobile` in a WebView (iOS `WKWebView`, Android `WebView`, React Native `react-native-webview`).

## How it works

```
Customer widget ──POST message──▶ server.js ──▶ bot.js ──▶ Claude (Messages API + tools)
       ▲                             │                         │
       └──────── live updates (SSE) ─┤◀──── tool results ──────┘
                                     │      price_options, show_plan_cards, show_buttons,
Rep console ◀─ live updates (SSE) ───┘      apply_offer, save_customer_details, handoff_to_human
```

- `src/catalog.js`: products, bundles, offer rules and the pricing math (year 1 vs year 2).
- `src/bot.js`: Max's instructions (the sales playbook), tool definitions, the tool loop, the handoff summary (structured JSON output) and the rep copilot.
- `src/server.js`: chat API, rep API, live updates, handoff flow. Conversations are kept in memory; swap in a database for production.
- `src/mock.js`: the scripted demo mode.
- `public/`: the widget, website, mobile preview, rep console and side-by-side demo. Plain HTML and JavaScript, no build step.

To change what Max sells, edit `src/catalog.js`. To change how Max sells, edit `SYSTEM_PROMPT` in `src/bot.js`.

## Tests

```bash
npm test
```

Covers the pricing math, offer limits, and the AI tool loop against a local fake API (no key needed).

## Before production

This is a demo. A real deployment needs a database, rep sign-in, rate limiting, HTTPS, consent and privacy notices for collecting contact details, and a review of the prompt against real conversations.
