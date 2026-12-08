// Lumora Connect sales agent server.
// - Customer chat API + live updates (Server-Sent Events) for the widget
// - Agent console API + live updates for human reps
// - Serves the demo website, widget, mobile preview and agent console

import express from "express";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runBotTurn, generateHandoffSummary, askCopilot } from "./bot.js";
import { runMockTurn, mockSummary, mockCopilot } from "./mock.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const AGENT_NAME = process.env.AGENT_NAME || "Sam";

const hasCredentials = () =>
  !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE ||
    fs.existsSync(path.join(os.homedir(), ".config", "anthropic")));
const DEMO_MODE = process.env.DEMO_MODE === "1" || !hasCredentials();

const bot = DEMO_MODE
  ? { turn: runMockTurn, summary: mockSummary, ask: mockCopilot }
  : { turn: runBotTurn, summary: generateHandoffSummary, ask: askCopilot };

// ---------- In-memory store (swap for a database in production) ----------

const conversations = new Map();
const customerStreams = new Map(); // conversation id -> Set(res)
const agentStreams = new Set();

const AGENT_WORDS = /^\s*(agent|human|representative|rep|real person|operator)\s*[.!]*\s*$|\b(talk|speak|chat)\s+(to|with)\s+(a|an|the)?\s*(agent|human|person|representative|someone)\b/i;

const WELCOME = {
  text: "Hi there! I'm Max from Lumora Connect. I can find you the best deal on internet, mobile and TV, and do all the math for you. What brings you in today?",
  buttons: ["Get new service", "Lower my bill", "See bundle deals", "Just browsing prices"],
};

function createConversation(channel) {
  const conv = {
    id: randomUUID().slice(0, 8),
    channel: channel === "mobile" ? "mobile" : "web",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    status: "bot", // bot -> waiting -> agent -> closed
    // Claude's view of the chat. It starts with the greeting so Max knows what it already said.
    history: [
      { role: "user", content: `[The shopper opened the chat on the Lumora ${channel === "mobile" ? "mobile app" : "website"}.]` },
      { role: "assistant", content: `${WELCOME.text}\n[Buttons shown: ${WELCOME.buttons.join(" | ")}]` },
    ],
    transcript: [],
    profile: {},
    offers: [],
    lastQuote: null,
    summary: null,
    handoffReason: null,
    unread: 0,
  };
  conversations.set(conv.id, conv);
  addMessage(conv, { from: "bot", ...WELCOME });
  return conv;
}

function addMessage(conv, msg) {
  const m = { id: randomUUID().slice(0, 8), at: Date.now(), cards: [], buttons: [], ...msg };
  conv.transcript.push(m);
  conv.updatedAt = m.at;
  if (msg.from === "customer" && conv.status !== "bot") conv.unread++;
  sendCustomer(conv.id, "message", m);
  sendAgents("message", { conversationId: conv.id, message: m });
  sendAgents("conversation", listItem(conv));
  return m;
}

function setStatus(conv, status) {
  conv.status = status;
  conv.updatedAt = Date.now();
  sendCustomer(conv.id, "status", { status, agentName: status === "agent" ? AGENT_NAME : null });
  sendAgents("conversation", listItem(conv));
}

function listItem(conv) {
  const last = conv.transcript.at(-1);
  return {
    id: conv.id, channel: conv.channel, status: conv.status, createdAt: conv.createdAt, updatedAt: conv.updatedAt,
    name: conv.profile.name || null, preview: last ? `${last.from === "customer" ? "" : last.from === "agent" ? "You: " : "Max: "}${last.text || ""}`.slice(0, 90) : "",
    temperature: conv.summary?.buying_temperature || null, handoffReason: conv.handoffReason, unread: conv.unread,
  };
}

function detail(conv) {
  const { history, ...rest } = conv; // never send raw model history to the browser
  return rest;
}

// ---------- Server-Sent Events ----------

function openStream(res) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.write(": connected\n\n");
  const ping = setInterval(() => res.write(": ping\n\n"), 20000);
  res.on("close", () => clearInterval(ping));
}
const write = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
function sendCustomer(id, event, data) { for (const res of customerStreams.get(id) || []) write(res, event, data); }
function sendAgents(event, data) { for (const res of agentStreams) write(res, event, data); }

// ---------- Handoff ----------

async function handOff(conv, reason) {
  if (conv.status !== "bot") return;
  conv.handoffReason = reason;
  setStatus(conv, "waiting");
  addMessage(conv, {
    from: "system",
    text: "Connecting you with a Lumora teammate now. They'll see everything we've talked about, so you won't need to repeat yourself.",
  });
  try {
    conv.summary = await bot.summary(conv, reason);
  } catch (err) {
    console.error("Summary failed:", err);
    conv.summary = { one_line: "Summary unavailable; read the transcript.", needs: [], objections: [], offers_made: [], open_questions: [] };
  }
  sendAgents("summary", { conversationId: conv.id, summary: conv.summary });
  sendAgents("conversation", listItem(conv));
}

// ---------- App ----------

const app = express();
app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(here, "..", "public")));

app.get("/api/config", (_req, res) => res.json({ demoMode: DEMO_MODE, agentName: AGENT_NAME }));

// Customer side
app.post("/api/conversations", (req, res) => {
  const conv = createConversation(req.body?.channel);
  res.json({ id: conv.id, transcript: conv.transcript, status: conv.status });
});

app.get("/api/conversations/:id", (req, res) => {
  const conv = conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: "Not found" });
  res.json({ id: conv.id, transcript: conv.transcript, status: conv.status, agentName: conv.status === "agent" ? AGENT_NAME : null });
});

app.get("/api/conversations/:id/stream", (req, res) => {
  const id = req.params.id;
  if (!conversations.has(id)) return res.status(404).end();
  openStream(res);
  if (!customerStreams.has(id)) customerStreams.set(id, new Set());
  customerStreams.get(id).add(res);
  res.on("close", () => customerStreams.get(id)?.delete(res));
});

app.post("/api/conversations/:id/messages", async (req, res) => {
  const conv = conversations.get(req.params.id);
  const text = String(req.body?.text || "").trim().slice(0, 2000);
  if (!conv) return res.status(404).json({ error: "Not found" });
  if (!text) return res.status(400).json({ error: "Empty message" });
  res.json({ ok: true });

  addMessage(conv, { from: "customer", text });
  if (conv.status === "closed") setStatus(conv, "bot");
  if (conv.status !== "bot") return; // a human is handling it

  if (AGENT_WORDS.test(text)) {
    addMessage(conv, { from: "bot", text: "Of course! Let me grab a teammate for you." });
    return handOff(conv, "asked_for_person");
  }

  sendCustomer(conv.id, "typing", { who: "bot" });
  try {
    const reply = await bot.turn(conv, text);
    addMessage(conv, { from: "bot", text: reply.text, buttons: reply.buttons, cards: reply.cards });
    if (reply.handoff) await handOff(conv, reply.handoff);
  } catch (err) {
    console.error("Bot error:", err);
    addMessage(conv, { from: "bot", text: "Sorry, I hit a snag on my end. Want me to connect you with a teammate?", buttons: ["Talk to a person", "Try again"] });
  }
});

// Agent side
app.get("/api/agent/conversations", (_req, res) => {
  res.json([...conversations.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(listItem));
});

app.get("/api/agent/conversations/:id", (req, res) => {
  const conv = conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: "Not found" });
  conv.unread = 0;
  res.json(detail(conv));
});

app.get("/api/agent/stream", (req, res) => {
  openStream(res);
  agentStreams.add(res);
  res.on("close", () => agentStreams.delete(res));
});

app.post("/api/agent/conversations/:id/join", async (req, res) => {
  const conv = conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: "Not found" });
  if (conv.status === "bot") await handOff(conv, "rep_took_over");
  if (conv.status !== "agent") {
    setStatus(conv, "agent");
    addMessage(conv, { from: "system", text: `${AGENT_NAME} from Lumora joined the chat.` });
  }
  res.json(detail(conv));
});

app.post("/api/agent/conversations/:id/messages", (req, res) => {
  const conv = conversations.get(req.params.id);
  const text = String(req.body?.text || "").trim().slice(0, 2000);
  if (!conv || !text) return res.status(400).json({ error: "Bad request" });
  if (conv.status !== "agent") setStatus(conv, "agent");
  conv.unread = 0;
  addMessage(conv, { from: "agent", text, agentName: AGENT_NAME });
  res.json({ ok: true });
});

app.post("/api/agent/conversations/:id/typing", (req, res) => {
  sendCustomer(req.params.id, "typing", { who: "agent" });
  res.json({ ok: true });
});

app.post("/api/agent/conversations/:id/ask", async (req, res) => {
  const conv = conversations.get(req.params.id);
  const q = String(req.body?.question || "").trim().slice(0, 1000);
  if (!conv || !q) return res.status(400).json({ error: "Bad request" });
  try {
    res.json({ answer: await bot.ask(conv, q) });
  } catch (err) {
    console.error("Copilot error:", err);
    res.status(500).json({ error: "Max couldn't answer right now." });
  }
});

app.post("/api/agent/conversations/:id/close", (req, res) => {
  const conv = conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: "Not found" });
  addMessage(conv, { from: "system", text: "This chat has ended. Thanks for choosing Lumora Connect!" });
  setStatus(conv, "closed");
  res.json({ ok: true });
});

app.listen(PORT, () => {
  console.log(`Lumora sales agent running at http://localhost:${PORT}`);
  console.log(DEMO_MODE
    ? "DEMO MODE: scripted replies (no Claude credentials found). Run `ant auth login` or set ANTHROPIC_API_KEY for the real AI agent."
    : "Claude mode: replies are generated live by Claude.");
  console.log(`  Website + chat widget:  http://localhost:${PORT}/`);
  console.log(`  Mobile app preview:     http://localhost:${PORT}/mobile.html`);
  console.log(`  Agent console:          http://localhost:${PORT}/agent.html`);
  console.log(`  Side-by-side demo:      http://localhost:${PORT}/demo.html`);
});
