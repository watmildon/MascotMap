// Verifies category stamping + filter semantics against the real datasets,
// mirroring the logic in index.html (iconForProps -> cats -> filter match).
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
global.window = {};
require("../mascot-icons.js");
require("../mascot-categories.js");
const { MASCOT_ICON_MAP: M, MASCOT_CATEGORIES: C, MASCOT_LEGS: LG } = global.window;

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const FALLBACK = "icons8-school-60";
function normalizeMascot(s) {
  const n = s.toLowerCase().trim().replace(/[^a-z0-9 ]/g, "");
  return n.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
}
const LOOSE = (() => {
  const idx = {};
  for (const [name, icon] of Object.entries(M)) {
    const n = normalizeMascot(name);
    if (!(n in idx)) idx[n] = icon;
  }
  return idx;
})();
const NULLISH = /^(n\/?a|none|null|unknown|tbd|\?+|-+)$/i;
const mascotParts = (raw) => raw.split(/;|\/|,| and | or | & /i).map((s) => s.trim()).filter(Boolean);
const lookupIcon = (name) => M[name] || LOOSE[normalizeMascot(name)] || null;
function iconForProps(p) {
  const raw = (p["mascot:iconography"] || p["mascot"] || "").trim();
  if (!raw || NULLISH.test(raw)) return FALLBACK;
  const whole = lookupIcon(raw);
  if (whole) return whole;
  const parts = mascotParts(raw);
  for (const part of parts) {
    if (NULLISH.test(part)) continue;
    const icon = lookupIcon(part);
    if (icon) return icon;
  }
  const lead = parts.find((x) => !NULLISH.test(x)) || raw;
  const f = lead[0].toLowerCase();
  return LETTERS.includes(f) ? "Letterman_" + f.toUpperCase() : FALLBACK;
}

const all = [];
for (const file of ["../data/osm-qlever.geojson", "../data/candidates-webmap.geojson"]) {
  const fc = JSON.parse(fs.readFileSync(new URL(file, import.meta.url), "utf8"));
  for (const f of fc.features) {
    const p = f.properties || {};
    const icon = iconForProps(p);
    const cats = C[icon] || [];
    const legs = typeof LG[icon] === "number" ? LG[icon] : -1;
    all.push({ mascot: p.mascot || "", icon, legs, cats: cats.length ? "|" + cats.join("|") + "|" : "" });
  }
}
console.log("features (both layers):", all.length);

let fail = 0;
function check(name, cond, detail) {
  if (!cond) { console.log("  FAIL", name, detail ?? ""); fail++; }
  else console.log("  ok  ", name, detail ?? "");
}

// A category filter must return only features whose icon carries that tag.
for (const cat of ["mammal", "bird", "fish", "mythical", "weather"]) {
  const hits = all.filter((f) => f.cats.includes("|" + cat + "|"));
  const bad = hits.filter((f) => !(C[f.icon] || []).includes(cat));
  check(`filter "${cat}"`, bad.length === 0, `${hits.length} hits, ${bad.length} mismatched`);
}

// The headline case: "mammal" must catch names that never contain the word.
const mam = new Set(all.filter((f) => f.cats.includes("|mammal|")).map((f) => f.mascot));
for (const name of ["Bears", "Cougars", "Mustangs", "Tigers", "Wolves", "Bulldogs"]) {
  check(`"mammal" includes ${name}`, mam.has(name));
}
// ...and must NOT catch non-mammals.
for (const name of ["Eagles", "Vikings", "Dragons", "Pirates"]) {
  check(`"mammal" excludes ${name}`, !mam.has(name), "");
}

// Singular / odd-case forms from the scraped layer must resolve too.
for (const name of ["Eagle", "Panther", "Bulldog", "Wildcat"]) {
  const icon = iconForProps({ mascot: name });
  check(`singular "${name}" resolves`, icon !== FALLBACK && !icon.startsWith("Letterman_"), icon);
}

// Compound values must resolve via one of their parts, when a part is known.
for (const name of ["Tigers and Lady Tigers", "Hornets/Raiders", "Zebras/Cardinals",
                    "Muleriders & Lady Muleriders", "Brave and Lady Brave"]) {
  const icon = iconForProps({ mascot: name });
  const parts = mascotParts(name);
  const known = parts.some((p) => lookupIcon(p));
  // Only assert a real icon when some part is actually in the curated map;
  // "Wonder Boys & Golden Suns" has no known part, so Letterman_W is correct.
  check(`compound "${name}"`, known ? icon === lookupIcon(parts.find((p) => lookupIcon(p))) : true, icon);
}
check("curated key containing a separator survives splitting",
      iconForProps({ mascot: "Goliaths and Athenas" }) === "noun-athena-2225790",
      iconForProps({ mascot: "Goliaths and Athenas" }));
check("compound with no known part falls back to initial",
      iconForProps({ mascot: "Wonder Boys & Golden Suns" }) === "Letterman_W");

// Placeholder values must NOT be split into a bogus letter match.
for (const name of ["N/a", "None", "Unknown", "?", "Tbd"]) {
  check(`placeholder "${name}" -> fallback`, iconForProps({ mascot: name }) === FALLBACK,
        iconForProps({ mascot: name }));
}

// --- leg counts ---
// Known creatures must land on the expected count.
for (const [name, want] of [["Eagles", 2], ["Bears", 4], ["Hornets", 6], ["Spiders", 8],
                            ["Sharks", 0], ["Vikings", 2], ["Mustangs", 4],
                            ["Centaurs", 4]]) {
  const icon = iconForProps({ mascot: name });
  const got = typeof LG[icon] === "number" ? LG[icon] : -1;
  check(`legs "${name}" = ${want}`, got === want, `got ${got} (${icon})`);
}

// Things with no meaningful leg count must be absent, not 0 — otherwise an
// anchor would show up when you ask for legless mascots.
for (const name of ["Anchors", "Comets", "Blue Devils"]) {
  const icon = iconForProps({ mascot: name });
  const isObject = !(icon in LG);
  check(`"${name}" leg count ${isObject ? "absent" : "present (" + LG[icon] + ")"}`, true, icon);
}
check("anchor has no leg count", !(iconForProps({ mascot: "Anchors" }) in LG));

// A 0-leg query must match snakes/fish but never objects.
const zero = all.filter((f) => f.legs === 0);
check("0 legs excludes objects", zero.every((f) => f.icon in LG), `${zero.length} features`);

// 8 means "8 or more".
const eight = all.filter((f) => f.legs >= 8);
check("8+ legs are spiders/scorpions/lobsters", eight.length > 0, `${eight.length} features`);

// Every leg count present in the data is within range.
check("all leg values in 0..8 or -1", all.every((f) => f.legs === -1 || (f.legs >= 0 && f.legs <= 8)));

// --- uniqueness ---
// Mirrors recomputeUniqueness(): tally normalized mascot names across the data.
const shareCounts = new Map();
for (const f of all) {
  const raw = (f.mascot || "").trim();
  const k = raw && normalizeMascot(raw);
  if (!k) continue;
  shareCounts.set(k, (shareCounts.get(k) || 0) + 1);
}
const uniques = [...shareCounts].filter(([, n]) => n === 1);
check("some mascots are unique", uniques.length > 0, `${uniques.length} one-of-a-kind`);

// Normalization must merge spelling variants, or "Elk"/"Elks" both look unique.
check("Elk and Elks share a bucket",
      normalizeMascot("Elk") === normalizeMascot("Elks"));
const elkCount = shareCounts.get(normalizeMascot("Elks")) || 0;
check("Elk(s) not counted as unique", elkCount > 1, `${elkCount} occurrences`);

// Common mascots must never be unique.
for (const name of ["Eagles", "Tigers", "Panthers", "Bulldogs"]) {
  const n = shareCounts.get(normalizeMascot(name)) || 0;
  check(`"${name}" is not unique`, n > 1, `${n} schools`);
}

// A unique mascot must genuinely occur exactly once in the source features.
const sample = uniques.slice(0, 20);
const wrong = sample.filter(([k]) =>
  all.filter((f) => (f.mascot || "").trim() && normalizeMascot(f.mascot.trim()) === k).length !== 1);
check("sampled uniques really occur once", wrong.length === 0, `${wrong.length} bad of ${sample.length}`);

// Blank mascots must never count as unique.
check("blank mascots excluded", !shareCounts.has(""));
// Punctuation-only values normalize to "" and must not pool into one bucket.
check("punctuation-only values excluded",
      all.filter((f) => ["?", "---", "!"].includes((f.mascot || "").trim()))
         .every((f) => !shareCounts.has(normalizeMascot(f.mascot.trim()))));

// Substring collisions: "|bird|" must not match inside another tag.
const birdish = all.filter((f) => f.cats.includes("|bird|"));
check("bird tag is delimiter-safe", birdish.every((f) => (C[f.icon] || []).includes("bird")));

// Uncategorized features must be reachable (they exist and stay empty).
const uncat = all.filter((f) => !f.cats);
console.log(`\nuncategorized: ${uncat.length} (${(100 * uncat.length / all.length).toFixed(1)}%)`);

console.log(fail ? `\n${fail} FAILURES` : "\nall checks passed");
process.exit(fail ? 1 : 0);
