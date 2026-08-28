// Resolve animal concept names to Wikidata TAXON entities by label, restricted to
// items that actually have a taxon rank (P105). This avoids the band/team/person
// collisions that plague bare mascot words, and avoids trusting memorized QIDs.
import fs from "node:fs";
const UA = "MascotMap-category-seed/0.2 (https://github.com/watmildon/MascotMap)";

const CLADES = { Q5113:"bird", Q7377:"mammal", Q152:"fish", Q10811:"reptile",
  Q10908:"amphibian", Q1390:"insect", Q1358:"arachnid", Q10876:"mollusc", Q6607:"crustacean" };

async function sparql(query) {
  const res = await fetch("https://query.wikidata.org/sparql?query=" + encodeURIComponent(query) + "&format=json",
    { headers: { Accept: "application/sparql-results+json", "User-Agent": UA } });
  if (!res.ok) throw new Error(`SPARQL ${res.status}: ${(await res.text()).slice(0,200)}`);
  return (await res.json()).results.bindings;
}

const names = JSON.parse(fs.readFileSync(new URL("./taxa-names.json", import.meta.url), "utf8"));

// For each English name, find taxon items (must have P105 taxon rank) whose label
// or common-name (P1843) matches, then walk P171* to the target clades.
const q = (batch) => `
SELECT ?name ?item ?itemLabel ?clade WHERE {
  VALUES ?name { ${batch.map((n) => JSON.stringify(n) + "@en").join(" ")} }
  ?item wdt:P105 ?rank .
  { ?item rdfs:label ?name } UNION { ?item wdt:P1843 ?name }
  OPTIONAL { ?item wdt:P171* ?clade . VALUES ?clade { ${Object.keys(CLADES).map((c)=>"wd:"+c).join(" ")} } }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;

const found = new Map();
for (let i = 0; i < names.length; i += 25) {
  const batch = names.slice(i, i + 25);
  let rows = [];
  try { rows = await sparql(q(batch)); }
  catch (e) { process.stderr.write(`  batch ${i} failed: ${e.message}\n`); }
  for (const r of rows) {
    const name = r.name.value;
    if (!found.has(name)) found.set(name, { name, items: new Map() });
    const qid = r.item.value.split("/").pop();
    const rec = found.get(name).items;
    if (!rec.has(qid)) rec.set(qid, { qid, label: r.itemLabel?.value, clades: new Set() });
    if (r.clade) rec.get(qid).clades.add(CLADES[r.clade.value.split("/").pop()]);
  }
  process.stderr.write(`  ${Math.min(i+25, names.length)}/${names.length}\n`);
}

// Consensus: a name maps to a clade if ALL matching taxa that resolved agree.
const out = {};
for (const name of names) {
  const rec = found.get(name);
  if (!rec) { out[name] = { clades: [], note: "no taxon match" }; continue; }
  const sets = [...rec.items.values()].filter((i) => i.clades.size);
  if (!sets.length) { out[name] = { clades: [], note: "taxon found, no clade" }; continue; }
  const tally = {};
  for (const s of sets) for (const c of s.clades) tally[c] = (tally[c] || 0) + 1;
  const agreed = Object.entries(tally).filter(([, n]) => n === sets.length).map(([c]) => c);
  out[name] = { clades: agreed, candidates: sets.length,
    examples: sets.slice(0, 3).map((s) => `${s.qid}:${s.label}:${[...s.clades].join("+")}`) };
}
fs.writeFileSync(new URL("./taxa-resolved.json", import.meta.url), JSON.stringify(out, null, 2));
const ok = Object.values(out).filter((o) => o.clades.length).length;
console.log(`resolved ${ok}/${names.length} names to a consensus clade`);
