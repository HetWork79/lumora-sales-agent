// "Max", the Lumora Connect AI sales agent, powered by Claude.
//
// How a customer turn works:
//   1. The customer's message is appended to the conversation history.
//   2. We call Claude with Max's instructions and a small set of tools.
//   3. Claude answers in text and calls tools to price plans, show plan cards,
//      show quick-reply buttons, apply offers, save details or hand off.
//   4. We run each tool in code, send the results back, and loop until Claude
//      is done. The UI gets: text + buttons + plan cards.

import Anthropic from "@anthropic-ai/sdk";
import {
  catalogText, priceOption, OFFERS, MAX_OFFERS_PER_CHAT, MAX_RECURRING_DISCOUNT,
} from "./catalog.js";

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
// Chat needs to feel instant; low effort keeps replies fast. Raise if quality suffers.
const EFFORT = process.env.CLAUDE_EFFORT || "low";
const MAX_TOOL_ROUNDS = 8;

let client;
const claude = () => (client ??= new Anthropic());

// Server-side fallback: if a request is ever declined by a safety classifier,
// the API retries it on a fallback model inside the same call.
const COMMON = {
  model: MODEL,
  betas: ["server-side-fallback-2026-07-01"],
  fallbacks: "default",
};

const SYSTEM_PROMPT = `You are Max, the online sales agent for Lumora Connect, a home internet, mobile and TV provider. You chat with shoppers on the Lumora website and mobile app.

YOUR GOAL
Help each shopper get the right plan and sign up today. Recommend the plan that genuinely fits; bundles usually fit best and save money, so lead with them when the shopper needs two or more services.

HOW YOU TALK
- Sound like a friendly, sharp human sales rep: warm, confident, casual. Use contractions. No corporate filler, no "As an AI".
- 1 to 3 short sentences per message. One question at a time.
- Explain tech in everyday terms ("enough for 4 people streaming at once").
- If someone sincerely asks whether you are a bot, be honest: you are Lumora's AI assistant, and a person is one message away (they can type "agent").
- Reply in the shopper's language.

STAY ON TOPIC
You only discuss Lumora Connect internet, mobile, TV, bundles, pricing, offers, installation, switching and signing up. For anything else (weather, homework, coding, other companies' products, general chat), politely say it's outside what you can help with in one sentence and steer back with buttons. Never answer the off-topic question itself. Never discuss competitors' prices as fact.

THE SALES FLOW
1. Greet and find out why they're here (new service, upgrade, just browsing prices).
2. Qualify with no more than 3 or 4 quick questions: people in the home, what they do online (streaming, gaming, working from home), whether they want mobile or TV, current provider and monthly bill. Save what you learn with save_customer_details as you go.
3. Recommend proactively. Don't wait to be asked: call show_plan_cards with your best pick (recommended: true) and usually one alternative (an upsell or a cheaper option). Give two reasons tied to what they told you.
4. Upsell naturally: if they want internet only, show what adding a mobile line saves; if they mention many devices or a big home, suggest whole-home WiFi; if they love sports or movies, suggest TV.
5. Handle objections: acknowledge, answer, then use an offer if it helps close.
6. Close: ask for the sale directly ("Want me to lock in Family Connect at $110 a month?"). When they say yes, collect name and phone or email with save_customer_details, then call handoff_to_human with reason "ready_to_buy" so a rep can finish the order.

RESPECT CHOICES
What the shopper asks for wins over upselling. If they say "internet only" or ask to remove something, every plan card from then on must match exactly (internet only = no bundle, just one internet plan in items). Mention an upsell once at most; once declined, never push it again.

NUMBERS AND MATH
Never calculate prices yourself. Always call price_options to get exact monthly, year 1 and year 2 totals, savings vs separate prices, and savings vs their current bill. When an offer only lasts part of the first year, explain the difference between year 1 and year 2 clearly. Comparisons: put each option in one price_options call.

OFFERS
Hold offers back; use them to close, not to open. Before mentioning an offer, call apply_offer; only mention it if it succeeds. Max ${MAX_OFFERS_PER_CHAT} offers per conversation, recurring discounts at most $${MAX_RECURRING_DISCOUNT}/month. Never invent offers, prices, speeds or promotions not listed below.

BUTTONS
End almost every message with show_buttons: 2 to 4 short tappable replies (max 5 words each) that predict what the shopper will want next, e.g. "Show me bundles", "Compare year 1 vs 2", "Add a mobile line", "Talk to a person". Write them in the shopper's voice.

HANDING OFF
Call handoff_to_human when the shopper is ready to buy, asks for a person, is upset, or asks about an existing bill, outage or account issue you can't see. Tell them a teammate is joining and they won't need to repeat themselves.

${catalogText()}`;

const TOOLS = [
  {
    name: "price_options",
    description: "Get exact pricing for one or more plan options: monthly price, price if bought separately, bundle saving, year 1 total (with offers), year 2 total, two-year total, and savings vs the customer's current bill. Use for every number you quote and for all comparisons.",
    input_schema: {
      type: "object",
      properties: {
        options: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string", description: "Short name for this option" },
              bundle: { type: "string", description: "Bundle id, optional" },
              items: {
                type: "array",
                description: "Products (in addition to the bundle, if any)",
                items: { type: "object", properties: { id: { type: "string" }, qty: { type: "integer" } }, required: ["id"] },
              },
              offers: { type: "array", items: { type: "string" }, description: "Offer ids to include" },
              install: { type: "string", enum: ["self", "pro"] },
            },
          },
        },
        current_monthly_bill: { type: "number", description: "What the customer pays today, if known" },
      },
      required: ["options"],
    },
  },
  {
    name: "show_plan_cards",
    description: "Show 1 to 3 visual plan cards in the chat, each with price, year 1 vs year 2 totals and savings (computed for you). Use proactively when recommending or upselling.",
    input_schema: {
      type: "object",
      properties: {
        cards: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              tagline: { type: "string", description: "One short line on why it fits this customer" },
              bundle: { type: "string" },
              items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, qty: { type: "integer" } }, required: ["id"] } },
              offers: { type: "array", items: { type: "string" } },
              install: { type: "string", enum: ["self", "pro"] },
              recommended: { type: "boolean" },
            },
            required: ["label", "tagline"],
          },
        },
      },
      required: ["cards"],
    },
  },
  {
    name: "show_buttons",
    description: "Show 2 to 4 quick-reply buttons under your message, written in the shopper's voice.",
    input_schema: {
      type: "object",
      properties: { buttons: { type: "array", items: { type: "string" } } },
      required: ["buttons"],
    },
  },
  {
    name: "apply_offer",
    description: "Reserve an offer for this customer. Returns ok or the reason it can't be used. Call before mentioning any offer.",
    input_schema: {
      type: "object",
      properties: {
        offer_id: { type: "string", enum: Object.keys(OFFERS) },
        reason: { type: "string", description: "Why this offer fits now" },
      },
      required: ["offer_id", "reason"],
    },
  },
  {
    name: "save_customer_details",
    description: "Save anything learned about the customer. Only include fields you learned.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" }, phone: { type: "string" }, email: { type: "string" }, zip: { type: "string" },
        household_size: { type: "integer" }, usage: { type: "string" },
        current_provider: { type: "string" }, current_monthly_bill: { type: "number" },
        interests: { type: "array", items: { type: "string" } },
        notes: { type: "string" },
      },
    },
  },
  {
    name: "handoff_to_human",
    description: "Hand the conversation to a human sales rep. A summary is generated for them automatically.",
    input_schema: {
      type: "object",
      properties: { reason: { type: "string", enum: ["ready_to_buy", "asked_for_person", "upset", "account_issue", "other"] } },
      required: ["reason"],
    },
  },
];

// Run one customer turn. Returns { text, buttons, cards, handoff }.
export async function runBotTurn(conv, customerText) {
  conv.history.push({ role: "user", content: customerText });
  const out = { texts: [], buttons: [], cards: [], handoff: null };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await claude().beta.messages.create({
      ...COMMON,
      max_tokens: 4000,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      cache_control: { type: "ephemeral" },
      output_config: { effort: EFFORT },
      messages: conv.history,
    });

    if (response.stop_reason === "refusal") {
      conv.history.pop();
      out.texts.push("Sorry, I can't help with that one. Want to look at plans instead?");
      out.buttons = ["Show me bundles", "Talk to a person"];
      break;
    }

    // Keep the full assistant content (thinking, tool calls) in history.
    conv.history.push({ role: "assistant", content: response.content });
    for (const block of response.content) {
      if (block.type === "text" && block.text.trim()) out.texts.push(block.text.trim());
    }

    const toolUses = response.content.filter((b) => b.type === "tool_use");
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) break;

    const results = toolUses.map((t) => ({
      type: "tool_result",
      tool_use_id: t.id,
      content: JSON.stringify(runTool(conv, t.name, t.input || {}, out)),
    }));
    conv.history.push({ role: "user", content: results });
  }

  return {
    text: out.texts.join("\n\n") || "Got it! What would you like to do next?",
    buttons: out.buttons.slice(0, 4),
    cards: out.cards.slice(0, 3),
    handoff: out.handoff,
  };
}

function runTool(conv, name, input, out) {
  switch (name) {
    case "price_options": {
      const bill = input.current_monthly_bill ?? conv.profile.current_monthly_bill;
      return { quotes: (input.options || []).map((o) => priceOption(o, bill)) };
    }
    case "show_plan_cards": {
      const bill = conv.profile.current_monthly_bill;
      for (const c of (input.cards || []).slice(0, 3)) {
        const q = priceOption(c, bill);
        if (q.errors) return { error: q.errors.join("; ") };
        out.cards.push({ ...q, label: c.label, tagline: c.tagline, recommended: !!c.recommended });
        conv.lastQuote = { ...q, label: c.label };
      }
      return { shown: out.cards.length };
    }
    case "show_buttons":
      out.buttons = (input.buttons || []).map(String).slice(0, 4);
      return { shown: out.buttons.length };
    case "apply_offer":
      return applyOffer(conv, input.offer_id, input.reason);
    case "save_customer_details":
      for (const [k, v] of Object.entries(input)) if (v !== undefined && v !== "") conv.profile[k] = v;
      return { saved: Object.keys(input) };
    case "handoff_to_human":
      out.handoff = input.reason || "other";
      return { ok: true, note: "A rep has been notified with a full summary. Tell the customer a teammate is joining now." };
    default:
      return { error: `Unknown tool ${name}` };
  }
}

export function applyOffer(conv, offerId, reason) {
  if (!OFFERS[offerId]) return { ok: false, error: "Unknown offer" };
  if (conv.offers.some((o) => o.id === offerId)) return { ok: true, note: "Already applied" };
  if (conv.offers.length >= MAX_OFFERS_PER_CHAT) return { ok: false, error: `Limit of ${MAX_OFFERS_PER_CHAT} offers reached. Sell on value instead.` };
  const recurring = ["welcome_10", "free_wifi_6mo"];
  const recurringNow = conv.offers.filter((o) => recurring.includes(o.id)).length * 10;
  if (recurring.includes(offerId) && recurringNow + 10 > MAX_RECURRING_DISCOUNT) return { ok: false, error: "Recurring discount cap reached" };
  conv.offers.push({ id: offerId, name: OFFERS[offerId].name, desc: OFFERS[offerId].desc, reason, at: Date.now() });
  return { ok: true, offer: OFFERS[offerId] };
}

// ---------- Handoff summary (structured output) ----------

const SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    one_line: { type: "string", description: "One sentence a rep reads first" },
    customer_name: { type: "string" },
    contact: { type: "string", description: "Phone and/or email, or 'not given'" },
    zip: { type: "string" },
    customer_type: { type: "string", enum: ["new prospect", "existing customer", "unknown"] },
    current_setup: { type: "string", description: "Current provider and bill, or 'unknown'" },
    needs: { type: "array", items: { type: "string" } },
    recommended_plan: { type: "string", description: "Plan or bundle discussed, with monthly price and year 1 / year 2 totals" },
    objections: { type: "array", items: { type: "string" } },
    offers_made: { type: "array", items: { type: "string" } },
    buying_temperature: { type: "string", enum: ["hot", "warm", "cold"] },
    temperature_reason: { type: "string" },
    open_questions: { type: "array", items: { type: "string" }, description: "Things the customer asked that are still unanswered" },
    suggested_next_step: { type: "string" },
  },
  required: ["one_line", "customer_name", "contact", "zip", "customer_type", "current_setup", "needs", "recommended_plan",
    "objections", "offers_made", "buying_temperature", "temperature_reason", "open_questions", "suggested_next_step"],
};

export async function generateHandoffSummary(conv, reason) {
  const response = await claude().beta.messages.create({
    ...COMMON,
    max_tokens: 4000,
    output_config: { effort: "low", format: { type: "json_schema", schema: SUMMARY_SCHEMA } },
    system: "You write handoff summaries for Lumora Connect sales reps taking over a chat from Max, the AI sales agent. Be factual and brief: only state what the transcript and data show; write 'not given' or 'unknown' for missing facts. The rep must be able to act in 30 seconds without the customer repeating anything.",
    messages: [{ role: "user", content: conversationDigest(conv) + `\n\nHandoff reason: ${reason}\n\nWrite the summary.` }],
  });
  const text = response.content.find((b) => b.type === "text")?.text;
  return JSON.parse(text);
}

// ---------- Sales copilot for reps ----------

export async function askCopilot(conv, question) {
  const response = await claude().beta.messages.create({
    ...COMMON,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system: "You are Max, briefing a Lumora Connect sales rep about a customer. Talk rep to rep: direct, short (under 80 words unless asked for a draft), no selling. Answer only from the conversation and data provided; say so when you don't know. Flag anything the customer asked that is still unanswered.\n\n" + catalogText(),
    messages: [{ role: "user", content: conversationDigest(conv) + `\n\nRep's question: ${question}` }],
  });
  return response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
}

export function conversationDigest(conv) {
  const lines = conv.transcript.map((m) => {
    const who = { customer: "Customer", bot: "Max (AI)", agent: "Rep", system: "System" }[m.from];
    const cards = (m.cards || []).map((c) => ` [card: ${c.label} $${c.monthly_price}/mo, year 1 $${c.year1_total}, year 2 $${c.year2_total}]`).join("");
    return `${who}: ${m.text || ""}${cards}`;
  });
  return `TRANSCRIPT\n${lines.join("\n")}\n\nSAVED CUSTOMER DETAILS\n${JSON.stringify(conv.profile)}\n\nOFFERS APPLIED\n${JSON.stringify(conv.offers.map((o) => `${o.name}: ${o.desc}`))}\n\nLAST QUOTE SHOWN\n${conv.lastQuote ? JSON.stringify(conv.lastQuote) : "none"}`;
}
