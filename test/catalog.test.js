import { test } from "node:test";
import assert from "node:assert/strict";
import { priceOption } from "../src/catalog.js";
import { applyOffer } from "../src/bot.js";

test("bundle price and saving vs separate", () => {
  const q = priceOption({ bundle: "family_connect" });
  assert.equal(q.monthly_price, 110);
  assert.equal(q.monthly_if_bought_separately, 120); // 70 + 2 x 25
  assert.equal(q.bundle_saving_per_month, 10);
  assert.equal(q.year1_total, 1320);
  assert.equal(q.year2_total, 1320);
});

test("welcome discount only affects year 1", () => {
  const q = priceOption({ bundle: "family_connect", offers: ["welcome_10"] });
  assert.equal(q.year1_total, 1200);
  assert.equal(q.year1_effective_monthly, 100);
  assert.equal(q.year2_total, 1320);
  assert.equal(q.two_year_total, 2520);
});

test("one-time fees and credits", () => {
  const q = priceOption({ bundle: "connect_triple", install: "pro", offers: ["switcher_100"] });
  assert.equal(q.monthly_price, 145);
  assert.equal(q.year1_total, 145 * 12 + 49 - 100);
  const free = priceOption({ items: [{ id: "internet_gig" }], install: "pro", offers: ["free_pro_install", "free_first_month"] });
  assert.equal(free.year1_total, 90 * 12 - 90);
});

test("savings vs current bill", () => {
  const q = priceOption({ bundle: "family_connect" }, 180);
  assert.equal(q.vs_current_bill.year1_saving, 180 * 12 - 1320);
});

test("extras on top of a bundle use multi-line price", () => {
  const q = priceOption({ bundle: "family_connect", items: [{ id: "mobile_unlimited", qty: 1 }, { id: "wifi_addon" }] });
  assert.equal(q.monthly_price, 110 + 25 + 10);
});

test("mobile without internet is flagged", () => {
  const q = priceOption({ items: [{ id: "mobile_unlimited" }] });
  assert.ok(q.errors.some((e) => e.includes("requires")));
});

test("offer limits", () => {
  const conv = { offers: [] };
  assert.equal(applyOffer(conv, "welcome_10", "x").ok, true);
  assert.equal(applyOffer(conv, "switcher_100", "x").ok, true);
  assert.equal(applyOffer(conv, "free_pro_install", "x").ok, false);
});
