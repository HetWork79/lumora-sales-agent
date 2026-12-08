// Exercises the Claude tool loop against a local fake Messages API, so the
// wiring (tools, pricing cards, buttons, offers, handoff, summary) is tested
// without an API key or network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let server;
const requests = [];
const queue = [];

before(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      const content = queue.shift();
      const stop = content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_x", type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } }));
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.ANTHROPIC_BASE_URL = `http://localhost:${server.address().port}`;
  process.env.ANTHROPIC_API_KEY = "test-key";
});
after(() => server.close());

test("tool loop produces cards, buttons, offers and handoff", async () => {
  const { runBotTurn, generateHandoffSummary } = await import("../src/bot.js");
  const conv = { history: [], transcript: [], profile: {}, offers: [], lastQuote: null };

  queue.push([
    { type: "tool_use", id: "t1", name: "save_customer_details", input: { household_size: 4, current_monthly_bill: 180 } },
    { type: "tool_use", id: "t2", name: "apply_offer", input: { offer_id: "welcome_10", reason: "price" } },
  ]);
  queue.push([
    { type: "text", text: "Family Connect fits a family of 4 best." },
    { type: "tool_use", id: "t3", name: "show_plan_cards", input: { cards: [{ label: "Family Connect", tagline: "Best fit", bundle: "family_connect", offers: ["welcome_10"], recommended: true }] } },
    { type: "tool_use", id: "t4", name: "show_buttons", input: { buttons: ["Lock it in", "Compare year 1 vs 2"] } },
  ]);
  queue.push([{ type: "tool_use", id: "t5", name: "handoff_to_human", input: { reason: "ready_to_buy" } }]);
  queue.push([{ type: "text", text: "A teammate is joining now." }]);

  const r = await runBotTurn(conv, "we're 4 people paying $180");
  assert.equal(r.cards.length, 1);
  assert.equal(r.cards[0].year1_total, 1200);
  assert.equal(r.cards[0].vs_current_bill.year1_saving, 960);
  assert.deepEqual(r.buttons, ["Lock it in", "Compare year 1 vs 2"]);
  assert.equal(r.handoff, "ready_to_buy");
  assert.match(r.text, /Family Connect fits/);
  assert.equal(conv.offers[0].id, "welcome_10");

  const first = requests[0];
  assert.match(first.url, /^\/v1\/messages/);
  assert.equal(first.body.model, "claude-opus-5-5");
  assert.equal(first.body.fallbacks, "default");
  assert.match(first.headers["anthropic-beta"], /server-side-fallback-2026-07-01/);
  // Tool results go back in one user message per round.
  const second = requests[1].body.messages.at(-1);
  assert.equal(second.role, "user");
  assert.equal(second.content.length, 2);

  queue.push([{ type: "text", text: JSON.stringify({ one_line: "Ready to buy", buying_temperature: "hot" }) }]);
  const s = await generateHandoffSummary(conv, "ready_to_buy");
  assert.equal(s.buying_temperature, "hot");
  assert.equal(requests.at(-1).body.output_config.format.type, "json_schema");
});
