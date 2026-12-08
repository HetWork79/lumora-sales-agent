// Lumora Connect product catalog, offer rules and pricing math.
// Lumora Connect is a fictional brand made up for this demo. All prices are
// invented, in US dollars per month before taxes.
//
// The bot never does arithmetic in its head: every price it quotes comes from
// priceOption() below, so year 1 vs year 2 numbers are always exact.

export const PRODUCTS = {
  internet_essentials: { name: "Internet Essentials", category: "internet", price: 50, detail: "300 Mbps, best for 1 to 2 people" },
  internet_plus: { name: "Internet Plus", category: "internet", price: 70, detail: "600 Mbps, families, gaming, work from home" },
  internet_gig: { name: "Internet Gig", category: "internet", price: 90, detail: "1 Gbps, heavy users and creators" },
  wifi_addon: { name: "Whole-home WiFi", category: "addon", price: 10, detail: "Mesh pods for large homes" },
  mobile_unlimited: { name: "Mobile Unlimited", category: "mobile", price: 30, multiLinePrice: 25, detail: "Unlimited data, 30 GB hotspot" },
  mobile_unlimited_plus: { name: "Mobile Unlimited Plus", category: "mobile", price: 40, multiLinePrice: 35, detail: "Unlimited data, 50 GB hotspot, HD video" },
  tv_select: { name: "TV Select", category: "tv", price: 60, detail: "125+ channels with locals, news and kids" },
  tv_silver: { name: "TV Silver", category: "tv", price: 80, detail: "175+ channels, premium movies, more sports" },
  tv_gold: { name: "TV Gold", category: "tv", price: 100, detail: "200+ channels, all premium networks, cloud DVR" },
};

export const BUNDLES = {
  connect_duo: { name: "Connect Duo", price: 90, items: [["internet_plus", 1], ["mobile_unlimited", 1]] },
  family_connect: { name: "Family Connect", price: 110, items: [["internet_plus", 1], ["mobile_unlimited", 2]] },
  connect_triple: { name: "Connect Triple", price: 145, items: [["internet_plus", 1], ["mobile_unlimited", 1], ["tv_select", 1]] },
  ultimate_home: { name: "Ultimate Home", price: 220, items: [["internet_gig", 1], ["mobile_unlimited_plus", 2], ["tv_silver", 1]] },
};

export const PRO_INSTALL_FEE = 49;

export const OFFERS = {
  welcome_10: { name: "Welcome discount", desc: "$10 off per month for 12 months", when: "Customer hesitates on price after a recommendation" },
  free_pro_install: { name: "Free pro install", desc: "Waives the $49 professional install fee", when: "Customer worries about setup" },
  free_wifi_6mo: { name: "Free whole-home WiFi", desc: "Whole-home WiFi free for 6 months", when: "Large home or WiFi dead zones" },
  switcher_100: { name: "Switcher credit", desc: "$100 one-time bill credit", when: "Customer is with another provider" },
  free_first_month: { name: "First month free", desc: "First month of internet free (once only)", when: "Customer is about to leave without buying" },
};

export const MAX_OFFERS_PER_CHAT = 2;
export const MAX_RECURRING_DISCOUNT = 20; // dollars per month

const money = (n) => Math.round(n * 100) / 100;

// Turn an option ({ bundle?, items?: [{id, qty}], offers?, install? }) into
// line items and exact year 1 / year 2 totals.
export function priceOption(option, currentMonthlyBill) {
  const errors = [];
  const counts = {};
  const add = (id, qty) => {
    if (!PRODUCTS[id]) { errors.push(`Unknown product: ${id}`); return; }
    counts[id] = (counts[id] || 0) + qty;
  };

  let bundle = null;
  if (option.bundle) {
    bundle = BUNDLES[option.bundle];
    if (!bundle) errors.push(`Unknown bundle: ${option.bundle}`);
  }
  for (const it of option.items || []) add(it.id, Math.max(1, Math.floor(it.qty || 1)));

  // Price everything separately (the "list" price) to show the bundle saving.
  const separateCounts = { ...counts };
  if (bundle) for (const [id, q] of bundle.items) separateCounts[id] = (separateCounts[id] || 0) + q;
  const separateMonthly = listPrice(separateCounts);

  // Actual monthly price: bundle price + extras on top.
  const monthlyBase = bundle ? bundle.price + extrasPrice(bundle, counts) : listPrice(counts);
  const hasInternet = Object.keys(separateCounts).some((id) => PRODUCTS[id].category === "internet");
  const hasMobile = Object.keys(separateCounts).some((id) => PRODUCTS[id].category === "mobile");
  if (hasMobile && !hasInternet) errors.push("Mobile requires Lumora home internet");

  const internetPrice = Math.max(0, ...Object.keys(separateCounts)
    .filter((id) => PRODUCTS[id].category === "internet").map((id) => PRODUCTS[id].price));

  const install = option.install === "pro" ? "pro" : "self";
  let oneTimeFees = install === "pro" ? PRO_INSTALL_FEE : 0;
  let oneTimeCredits = 0;
  let year1Discount = 0;
  let recurringMonthly = 0;
  const offerLines = [];

  for (const offerId of option.offers || []) {
    switch (offerId) {
      case "welcome_10":
        year1Discount += 10 * 12; recurringMonthly += 10;
        offerLines.push("Welcome discount: -$10/mo for months 1 to 12"); break;
      case "free_pro_install":
        if (install === "pro") { oneTimeCredits += PRO_INSTALL_FEE; offerLines.push("Pro install fee waived: -$49"); }
        else offerLines.push("Free pro install (not used: self-install chosen)");
        break;
      case "free_wifi_6mo":
        if (separateCounts.wifi_addon) { year1Discount += 10 * 6; offerLines.push("Whole-home WiFi free for 6 months: -$60"); recurringMonthly += 10; }
        else errors.push("free_wifi_6mo needs wifi_addon in the option");
        break;
      case "switcher_100":
        oneTimeCredits += 100; offerLines.push("Switcher credit: -$100 one time"); break;
      case "free_first_month":
        if (internetPrice) { oneTimeCredits += internetPrice; offerLines.push(`First month of internet free: -$${internetPrice}`); }
        break;
      default: errors.push(`Unknown offer: ${offerId}`);
    }
  }
  if (recurringMonthly > MAX_RECURRING_DISCOUNT) errors.push(`Recurring discounts exceed $${MAX_RECURRING_DISCOUNT}/mo`);

  const year1Total = money(monthlyBase * 12 - year1Discount + oneTimeFees - oneTimeCredits);
  const year2Total = money(monthlyBase * 12);
  const result = {
    label: option.label || (bundle ? bundle.name : "Custom plan"),
    lines: describeLines(bundle, counts),
    monthly_price: money(monthlyBase),
    monthly_if_bought_separately: money(separateMonthly),
    bundle_saving_per_month: money(separateMonthly - monthlyBase),
    install,
    offers_applied: offerLines,
    year1_effective_monthly: money(year1Total / 12),
    year1_total: year1Total,
    year2_monthly: money(monthlyBase),
    year2_total: year2Total,
    two_year_total: money(year1Total + year2Total),
  };
  if (typeof currentMonthlyBill === "number" && currentMonthlyBill > 0) {
    result.vs_current_bill = {
      current_monthly: currentMonthlyBill,
      year1_saving: money(currentMonthlyBill * 12 - year1Total),
      year2_saving: money(currentMonthlyBill * 12 - year2Total),
    };
  }
  if (errors.length) result.errors = errors;
  return result;
}

function listPrice(counts) {
  const mobileLines = Object.entries(counts)
    .filter(([id]) => PRODUCTS[id]?.category === "mobile").reduce((s, [, q]) => s + q, 0);
  let total = 0;
  for (const [id, q] of Object.entries(counts)) {
    const p = PRODUCTS[id];
    if (!p) continue;
    const unit = p.category === "mobile" && mobileLines >= 2 ? p.multiLinePrice : p.price;
    total += unit * q;
  }
  return total;
}

// Extra items added on top of a bundle. Extra mobile lines get the multi-line rate.
function extrasPrice(bundle, counts) {
  let total = 0;
  for (const [id, q] of Object.entries(counts)) {
    const p = PRODUCTS[id];
    total += (p.category === "mobile" ? p.multiLinePrice : p.price) * q;
  }
  return total;
}

function describeLines(bundle, counts) {
  const lines = [];
  if (bundle) {
    lines.push(`${bundle.name}: ` + bundle.items.map(([id, q]) => (q > 1 ? `${q} x ` : "") + PRODUCTS[id].name).join(" + "));
  }
  for (const [id, q] of Object.entries(counts)) lines.push((q > 1 ? `${q} x ` : "") + PRODUCTS[id].name + (bundle ? " (add-on)" : ""));
  return lines;
}

// Plain-text catalog for the system prompt.
export function catalogText() {
  const p = Object.entries(PRODUCTS).map(([id, x]) =>
    `- ${id}: ${x.name}, $${x.price}/mo${x.multiLinePrice ? ` ($${x.multiLinePrice}/line with 2+ lines)` : ""} - ${x.detail}`).join("\n");
  const b = Object.entries(BUNDLES).map(([id, x]) =>
    `- ${id}: ${x.name}, $${x.price}/mo = ` + x.items.map(([i, q]) => (q > 1 ? `${q} x ` : "") + PRODUCTS[i].name).join(" + ")).join("\n");
  const o = Object.entries(OFFERS).map(([id, x]) => `- ${id}: ${x.desc}. Use when: ${x.when}`).join("\n");
  return `PRODUCTS (ids for tools)\n${p}\n\nBUNDLES\n${b}\n\nOFFERS (at most ${MAX_OFFERS_PER_CHAT} per conversation, recurring discounts at most $${MAX_RECURRING_DISCOUNT}/mo)\n${o}\n\nOTHER FACTS: no annual contract, free modem, unlimited home data, free self-install kit or $${PRO_INSTALL_FEE} pro install, 30-day money-back guarantee, customers keep their phone number. Mobile requires Lumora home internet.`;
}
