// Demo mode: a scripted stand-in for Claude so the interfaces can be clicked
// through with no API key. It uses the same pricing engine, so cards and math
// are real. Start the server with an API key (or `ant auth login`) for the
// actual AI agent.

import { priceOption } from "./catalog.js";
import { applyOffer } from "./bot.js";

const has = (t, ...words) => words.some((w) => t.includes(w));

export async function runMockTurn(conv, text) {
  const t = text.toLowerCase();
  const p = conv.profile;
  const bill = p.current_monthly_bill;
  const card = (opt, label, tagline, recommended = false) => {
    const q = priceOption(opt, bill);
    conv.lastQuote = { ...q, label };
    return { ...q, label, tagline, recommended };
  };
  await new Promise((r) => setTimeout(r, 600));

  const billMatch = t.match(/\$?\s?(\d{2,3})(?:\s?(?:a|per|\/)\s?mo|\s?dollars|\s?bucks)?/);
  if (has(t, "pay", "bill", "currently", "with ") && billMatch) p.current_monthly_bill = Number(billMatch[1]);
  const provider = t.match(/(?:with|from|have)\s+([a-z]+)\s*(?:now|currently|today)?/);
  if (has(t, "switch", "provider", "currently with", "i'm with", "im with") && provider) p.current_provider = provider[1];
  const people = t.match(/(\d+)\s*(?:people|of us|person|in the house|kids)/);
  if (people) p.household_size = Number(people[1]);

  if (has(t, "@") || /\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/.test(t)) {
    const name = text.match(/(?:i'm|im|name is|this is)\s+([A-Z][a-z]+)/i);
    if (name) p.name = name[1];
    if (t.includes("@")) p.email = text.match(/\S+@\S+/)[0];
    const phone = text.match(/\d{3}[\s.-]?\d{3}[\s.-]?\d{4}/); if (phone) p.phone = phone[0];
    return { text: `Perfect${p.name ? ", " + p.name : ""}! I'm bringing in a teammate to lock in your order and pick an install date. They'll have everything we talked about, so no need to repeat yourself.`, buttons: [], cards: [], handoff: "ready_to_buy" };
  }
  if (has(t, "yes", "lock it", "sign me up", "let's do it", "lets do it", "i'll take", "buy")) {
    return { text: "Love it. What's your name and the best phone or email to reach you? Then I'll get your order started.", buttons: [], cards: [] };
  }
  if (has(t, "expensive", "too much", "cheaper", "pricey", "budget")) {
    const r = applyOffer(conv, "welcome_10", "Price hesitation");
    const offers = r.ok ? ["welcome_10"] : [];
    return {
      text: r.ok
        ? "Totally fair. I can take $10 off every month for your first year. Here's how that lands for year 1 vs year 2:"
        : "Fair point. Here's the most budget-friendly setup that still covers your household:",
      cards: [card({ bundle: "family_connect", offers }, "Family Connect", "Same plan, welcome discount applied", true)],
      buttons: ["Lock it in", "Compare year 1 vs 2", "Talk to a person"],
    };
  }
  if (has(t, "switch", "contract", "provider", "currently with", "leave")) {
    const r = applyOffer(conv, "switcher_100", "Switching from another provider");
    return {
      text: `Switching is easy: you keep your number${r.ok ? ", and I'll add a $100 credit to cover any early-exit costs" : ""}. What do you pay today, roughly?`,
      buttons: ["About $150 a month", "About $200 a month", "Not sure"],
      cards: [],
    };
  }
  if (has(t, "compare", "year", "math", "save", "saving")) {
    const offers = conv.offers.map((o) => o.id).filter((id) => id !== "free_pro_install");
    const a = priceOption({ bundle: "family_connect", offers }, bill);
    const b = priceOption({ bundle: "connect_triple", offers }, bill);
    const vs = a.vs_current_bill ? ` Compared with your $${bill}/mo today, Family Connect saves you $${a.vs_current_bill.year1_saving} in year 1.` : "";
    return {
      text: `Here's the side by side. Family Connect is $${a.year1_total} in year 1 and $${a.year2_total} in year 2. Connect Triple adds TV for $${b.year1_total} in year 1 and $${b.year2_total} in year 2.${vs}`,
      cards: [card({ bundle: "family_connect", offers }, "Family Connect", "Internet + 2 lines", true), card({ bundle: "connect_triple", offers }, "Connect Triple", "Adds 125+ TV channels")],
      buttons: ["Lock in Family Connect", "Add TV instead", "Talk to a person"],
    };
  }
  if (has(t, "tv", "sports", "movies", "channels")) {
    return {
      text: "If you watch a lot of sports or movies, TV Silver is the sweet spot. Bundled, here's what it looks like:",
      cards: [card({ bundle: "connect_triple" }, "Connect Triple", "Internet, a mobile line and 125+ channels", true), card({ bundle: "ultimate_home" }, "Ultimate Home", "Gig speed, 2 premium lines, TV Silver")],
      buttons: ["Compare year 1 vs 2", "That's too much", "Lock it in"],
    };
  }
  if (has(t, "bundle", "new service", "deal", "offer", "family", "lines", "people", "mobile", "about $", "a month", "not sure")) {
    const size = p.household_size || 4;
    return {
      text: `For a household of ${size}, I'd go with Family Connect: 600 Mbps handles everyone streaming at once, and you get 2 unlimited lines for $10 less than buying them separately.`,
      cards: [card({ bundle: "family_connect" }, "Family Connect", "Best fit: fast internet + 2 unlimited lines", true), card({ bundle: "connect_triple" }, "Connect Triple", "Add 125+ TV channels")],
      buttons: ["Compare year 1 vs 2", "That's too much", "Add TV", "Lock it in"],
    };
  }
  if (has(t, "internet", "speed", "wifi", "upgrade")) {
    return { text: "Happy to help with internet! How many people are in your home, and does anyone game or work from home?", buttons: ["2 people", "4 people, we stream a lot", "I work from home"], cards: [] };
  }
  if (has(t, "browsing", "price", "plans", "cost")) {
    return {
      text: "Here are our most popular picks. Most families save the most with a bundle:",
      cards: [card({ items: [{ id: "internet_plus" }] }, "Internet Plus", "600 Mbps on its own"), card({ bundle: "family_connect" }, "Family Connect", "Internet + 2 unlimited lines", true)],
      buttons: ["Tell me about bundles", "Compare year 1 vs 2", "Internet only"],
    };
  }
  return {
    text: "That's outside what I can help with here, but I'm great with internet, mobile and TV plans. What can I help you find?",
    buttons: ["New service", "Lower my bill", "Show me bundles"],
    cards: [],
  };
}

export async function mockSummary(conv, reason) {
  const p = conv.profile;
  const q = conv.lastQuote;
  const objections = conv.transcript.filter((m) => m.from === "customer" && /expensive|too much|cheaper|contract/i.test(m.text)).map((m) => m.text);
  return {
    one_line: `${p.name || "Shopper"} wants ${q ? q.label : "a bundle"}${reason === "ready_to_buy" ? " and is ready to buy" : ""}; confirm details and close.`,
    customer_name: p.name || "not given",
    contact: [p.phone, p.email].filter(Boolean).join(", ") || "not given",
    zip: p.zip || "not given",
    customer_type: "new prospect",
    current_setup: p.current_provider || p.current_monthly_bill ? `${p.current_provider || "Other provider"}${p.current_monthly_bill ? `, about $${p.current_monthly_bill}/mo` : ""}` : "unknown",
    needs: [p.household_size ? `Household of ${p.household_size}` : "Household size not given", "Fast internet for streaming", "Mobile lines"],
    recommended_plan: q ? `${q.label}: $${q.monthly_price}/mo, year 1 $${q.year1_total}, year 2 $${q.year2_total}` : "not discussed",
    objections: objections.length ? objections : ["none raised"],
    offers_made: conv.offers.length ? conv.offers.map((o) => `${o.name} (${o.desc})`) : ["none"],
    buying_temperature: reason === "ready_to_buy" ? "hot" : "warm",
    temperature_reason: reason === "ready_to_buy" ? "Said yes and shared contact details" : "Engaged but has not committed",
    open_questions: [],
    suggested_next_step: reason === "ready_to_buy" ? "Confirm address, pick an install date and apply the offers above." : "Ask what is holding them back and offer to answer it.",
  };
}

export async function mockCopilot(conv, question) {
  const s = conv.summary || (await mockSummary(conv, "other"));
  return `Demo mode answer. ${s.one_line} Needs: ${s.needs.join("; ")}. Offers so far: ${s.offers_made.join("; ")}. Next step: ${s.suggested_next_step}`;
}
