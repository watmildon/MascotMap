// Generates scraper-issues.json: mascot values in the scraped dataset that look
// like extraction defects rather than real mascots.
//
// Deliberately conservative. A value is only reported when the *shape* of the
// string indicates the scraper grabbed the wrong text — page furniture, prose,
// a school name, a URL. Values that are simply mascots we lack an icon for
// ("Ramblers", "Gaels", "Dons") are NOT issues and are excluded; they are an
// icon-coverage gap on our side, reported separately as a summary count.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
global.window = {};
require("../mascot-icons.js");
const ICONS = global.window.MASCOT_ICON_MAP;

const SRC = "data/candidates-webmap.geojson";
const fc = JSON.parse(fs.readFileSync(new URL("../" + SRC, import.meta.url), "utf8"));

const normalize = (s) => {
  const n = s.toLowerCase().trim().replace(/[^a-z0-9 ]/g, "");
  return n.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
};
const LOOSE = {};
for (const [k, v] of Object.entries(ICONS)) {
  const n = normalize(k);
  if (!(n in LOOSE)) LOOSE[n] = v;
}
const known = (s) => Boolean(ICONS[s] || LOOSE[normalize(s)]);

// Each rule: id, human description, and a test over the raw mascot string.
// `suggestion` tells the scraper owner what the value should have been.
const RULES = [
  {
    id: "url-or-social-handle",
    description: "Mascot field contains a URL or social-media handle.",
    suggestion: "Strip links before extracting; the mascot is elsewhere on the page.",
    severity: "high",
    test: (s) => /https?:\/\/|www\.|\.com\b|\.org\b|instagram|twitter|facebook|igsh=/i.test(s),
  },
  {
    id: "site-navigation-text",
    description: "Value is website navigation or app furniture, not a mascot.",
    suggestion: "Exclude nav/menu/sidebar regions from the extraction scope.",
    severity: "high",
    test: (s) => /^(popular pages|guardian parent app|campuses near me|team archive|home|menu|search|login|calendar|news|about|contact|athletics|staff|students|parents|download .*)$/i.test(s.trim()),
  },
  {
    id: "prose-sentence",
    description: "Value is a sentence or descriptive prose, not a mascot name.",
    suggestion: "Reject candidates containing verbs/clauses; cap length and word count.",
    severity: "high",
    test: (s) => /\b(is an?|is the|that lives|during the|modeled after|refers? to|named after|compete[sd]?|represent[sd]?)\b/i.test(s),
  },
  {
    id: "person-title",
    description: "Value is a person's name or job title (e.g. a superintendent).",
    suggestion: "Reject candidates preceded by a person title on the page.",
    severity: "high",
    test: (s) => /\b(superintendent|principal|coach|director|president|dr\.|mr\.|mrs\.|ms\.)\b/i.test(s),
  },
  {
    id: "school-name-with-mascot",
    description: "Value is the school name with the mascot appended (e.g. 'Schnepf Elementary Trailblazers').",
    suggestion: "Strip the school-name prefix; the remaining recognised word is the mascot.",
    severity: "medium",
    // Contains a school keyword AND a word we recognise as a mascot, so the
    // mascot is recoverable rather than absent.
    test: (s) => /\b(high school|middle school|elementary|academy|school district|district|charter school|campus|isd)\b/i.test(s)
      && s.split(/\s+/).some((w) => w.length > 3 && known(w)),
  },
  {
    id: "school-or-district-name",
    description: "Value is the school/district name with no mascot in it.",
    suggestion: "Reject candidates that match the feature's own name field or contain school/district keywords.",
    severity: "high",
    test: (s) => /\b(high school|middle school|elementary|academy|school district|district|charter school|campus|isd)\b/i.test(s),
  },
  {
    id: "individual-mascot-name",
    description: 'Value is the costumed mascot\'s personal name ("Leo the Lion") rather than the team mascot ("Lions").',
    suggestion: 'Extract the mascot type; for "X the Y" keep Y, pluralized.',
    severity: "medium",
    test: (s) => /^[A-Z][\w'.-]* the [A-Z]/.test(s.trim()),
  },
  {
    id: "placeholder-value",
    description: 'Placeholder standing in for a missing mascot ("N/a", "None", "TBD").',
    suggestion: "Emit no mascot key at all rather than a placeholder string.",
    severity: "low",
    test: (s) => /^(n\/?a|none|null|unknown|tbd|-+|\?+)$/i.test(s.trim()),
  },
  {
    id: "overlong-value",
    description: "Value is far longer than any plausible mascot name.",
    suggestion: "Cap extracted mascot values at roughly 40 characters.",
    severity: "medium",
    test: (s) => s.trim().length > 45,
  },
];

// Collect distinct values with their occurrences and example features.
const values = new Map();
for (const f of fc.features) {
  const p = f.properties || {};
  const raw = (p.mascot ?? "").trim();
  if (!values.has(raw)) values.set(raw, { count: 0, examples: [] });
  const e = values.get(raw);
  e.count++;
  if (e.examples.length < 5) e.examples.push({ name: p.name ?? null, osm_id: p.osm_id ?? null });
}

const issuesById = new Map();
let flaggedFeatures = 0;
for (const [value, meta] of values) {
  // First matching rule wins, so each value is reported once under its clearest cause.
  const rule = RULES.find((r) => r.test(value));
  if (!rule) continue;
  if (!issuesById.has(rule.id)) {
    issuesById.set(rule.id, {
      id: rule.id, severity: rule.severity, description: rule.description,
      suggestion: rule.suggestion, distinct_values: 0, affected_features: 0, examples: [],
    });
  }
  const bucket = issuesById.get(rule.id);
  bucket.distinct_values++;
  bucket.affected_features += meta.count;
  flaggedFeatures += meta.count;
  bucket.examples.push({ value, occurrences: meta.count, features: meta.examples });
}

// Keep the report readable: most-frequent examples first, capped per rule.
for (const b of issuesById.values()) {
  b.examples.sort((a, b2) => b2.occurrences - a.occurrences);
  b.examples = b.examples.slice(0, 25);
}

// Separately: values that are plausibly real mascots we simply have no icon for.
// Not scraper defects — included so the counts add up and nobody chases them.
let unmatchedNoIcon = 0, unmatchedDistinct = 0;
for (const [value, meta] of values) {
  if (!value || RULES.some((r) => r.test(value))) continue;
  if (!known(value)) { unmatchedNoIcon += meta.count; unmatchedDistinct++; }
}

const report = {
  generated_by: "tools/scraper-issues.mjs",
  source_file: SRC,
  total_features: fc.features.length,
  distinct_mascot_values: values.size,
  flagged_features: flaggedFeatures,
  note: "Only values whose SHAPE indicates a bad extraction are listed. Mascots that are simply missing an icon in this project are counted under not_an_issue and need no scraper change.",
  issues: [...issuesById.values()].sort((a, b) => b.affected_features - a.affected_features),
  not_an_issue: {
    unrecognized_but_plausible_mascots: {
      distinct_values: unmatchedDistinct,
      affected_features: unmatchedNoIcon,
      description: "Values that look like genuine mascots but match no icon in this project (e.g. 'Ramblers', 'Gaels', 'Dons'). An icon-coverage gap on our side, not a scraper defect.",
    },
  },
};

const out = new URL("../scraper-issues.json", import.meta.url);
fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
console.log(`wrote scraper-issues.json: ${report.issues.length} issue types, ${flaggedFeatures} features flagged`);
for (const i of report.issues) console.log(`  ${i.severity.padEnd(6)} ${i.id.padEnd(26)} ${String(i.affected_features).padStart(4)} features / ${i.distinct_values} values`);
console.log(`  (not an issue: ${unmatchedNoIcon} features with plausible but unknown mascots)`);
