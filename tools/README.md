# tools/

Authoring pipeline for mascot **categories** — the data behind searching
"mammal" and getting bears, cougars and mustangs.

## Why categories attach to icons

`mascot-icons.js` is a hand-curated map of ~850 mascot names/aliases onto **221
icon concepts** ("Gators", "Alligators" and "Irrigators" all → `alligator`).
That map has already done the hard disambiguation work, so categories attach to
the 221 icons rather than the ~982 distinct mascot strings. Every alias inherits
its icon's categories, and new aliases get categorized for free.

## Files

| file | role |
|---|---|
| `categories-src.json` | **edit this** — normalized concept name → category tags |
| `legs-src.json` | **edit this** — normalized concept name → leg count (or `null`) |
| `icon-index.json` | generated: normalized name → real icon filename(s) |
| `build-categories.mjs` | expands the source into `../mascot-categories.js` |
| `test-filter.mjs` | checks category tagging against the real GeoJSON |
| `test-wiring.mjs` | runs the page's own inline script against a DOM stub |
| `scraper-issues.mjs` | generates `../scraper-issues.json` for the scraper owner |
| `resolve-taxa.mjs`, `taxa-names.json`, `taxa-resolved.json` | Wikidata probe (see below) |

## Workflow

```sh
# after editing categories-src.json (or mascot-icons.js)
node tools/build-categories.mjs
node tools/test-filter.mjs
node tools/test-wiring.mjs
```

`build-categories.mjs` **fails** if any icon lacks a category *or* a leg entry,
so a new icon can't silently become unsearchable or drop out of the slider.

## Leg counts

`legs-src.json` feeds `window.MASCOT_LEGS` and the 0–8+ slider. Three rules:

- **`null` means "legs don't apply"** — anchors, weather, plants. These are
  omitted from the output entirely, which is deliberately different from a
  recorded `0` (snakes, fish, dolphins, ghosts). Without that split, asking for
  legless mascots would return every anchor on the map.
- **`8` means "8 or more"**, matching the slider's top notch.
- **The mascot wins over the icon.** Several icons draw an *object* that stands
  for a legged being — Vikings/Spartans/Knights are people drawn as helmets,
  Longhorns are cattle drawn as a skull. People search the mascot, so those
  carry the being's legs (2, 2, 2, 4), not the object's `null`. Keys prefixed
  with `_` in the JSON are notes and are stripped at build time.

Positions 1, 3, 5 and 7 match nothing in the current data; the slider labels
them "(none)" rather than silently showing an empty map. "Centaurs" resolves to the archer
icon, which maps to no other mascot, so that icon carries 4 legs — same rule as
Vikings: the mascot is what people search for.

## On Wikidata

Wikidata was evaluated as the source of the taxonomy and **rejected as a runtime
dependency**. Two findings, reproducible via `resolve-taxa.mjs`:

1. **Entity resolution is wrong for this vocabulary.** Sports teams and bands
   outrank animals for exactly the words in the data: "Eagles" → the rock band,
   "Panthers" → a university, "Chargers" → the NFL team.
2. **Vernacular groupings aren't taxa.** "eagle" matches *zero* items with a
   taxon rank (P105) — it spans several genera, so it exists only as a
   non-taxon concept. Same for bear, owl, dog, and ~66 others.

Restricting to taxa and requiring clade consensus resolved only 41/119 names,
and the successes included silent errors — "peacock" and "phoenix" both matched
*moth* species and came back tagged `insect`. Verifying that output costs more
than authoring 221 categories by hand.

`taxa-resolved.json` is kept as evidence, not as an input. The mascot vocabulary
is also partly metonymic ("Shockers" → Wheat, "Coalers" → Miners, "Big Red" → a
letter E), which no knowledge graph resolves anyway.

## The "one-of-a-kind" filter

Counts how many schools share each mascot, keyed on the **normalized** name
(`normalizeMascot`) so "Elk" and "Elks" land in one bucket rather than each
looking like a one-off. Values that normalize to an empty string ("?", "---")
are skipped, or they would all pool into a single bogus bucket.

The count depends on which layers are visible, so it is recomputed on load and
whenever a layer toggle changes:

| visible | one-of-a-kind mascots |
|---|---|
| OSM only | 522 |
| scraped only | 2,156 |
| both | 2,350 |

Both-layers is less than the sum because 328 mascots that are unique *within*
one layer also appear in the other.

## Scraper issue report

`node tools/scraper-issues.mjs` writes `scraper-issues.json` at the repo root —
a hand-off document for whoever maintains the scraper behind
`data/candidates-webmap.geojson`.

It reports only values whose **shape** shows a bad extraction: URLs, site
navigation text, prose, person titles, school names, placeholders. Rules are
ordered most-specific first and each value is reported once, under its clearest
cause.

Deliberately **excluded**: values that are simply mascots this project has no
icon for ("Ramblers", "Gaels", "Dons"). Those are an icon-coverage gap on our
side, not a scraper defect — counted under `not_an_issue` so the numbers
reconcile without sending anyone on a chase.

Regenerate after refreshing the scraped data.
