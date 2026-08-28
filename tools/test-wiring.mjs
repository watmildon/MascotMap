// Sanity-checks the page's own inline script by evaluating it with a minimal
// DOM/MapLibre stub, so the wiring (chips, datalist, filter expressions) is
// exercised rather than reimplemented.
import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];

const els = {};
function mkEl(tag = "div") {
  const e = { tagName: tag, children: [], dataset: {}, style: {}, attrs: {},
    textContent: "", value: "", _listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(k, f) { (this._listeners[k] ||= []).push(f); },
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    querySelectorAll() { return this.children; } };
  return e;
}
for (const id of ["map","panel","status","mascot-filter","category-list","chips","count-osm","count-scraped","toggle-osm","toggle-scraped","legs-enabled","legs-slider","legs-value","legs-ticks","legs-row","unique-only","unique-count","unique-row"]) els[id] = mkEl();

const filtersSet = {};
const sources = {};
const mapStub = {
  _handlers: {},
  on(ev, a, b) { if (ev === "load") this._handlers.load = a; },
  addControl(){}, addSource(id, o){ sources[id] = { _data: o.data, setData(d){ this._data = d; } }; },
  addLayer(){}, getSource(id){ return sources[id]; },
  setFilter(layer, f){ filtersSet[layer] = f; },
  setLayoutProperty(){}, getCanvas(){ return { style: {} }; },
  hasImage(){ return true; }, addImage(){}, loadImage(){ return Promise.resolve({data:{}}); },
};

const ctx = {
  console,
  document: { getElementById: (id) => els[id] ?? mkEl(), createElement: (t) => mkEl(t) },
  maplibregl: { Map: function(){ return mapStub; }, NavigationControl: function(){},
                GeolocateControl: function(){}, Popup: function(){} },
  fetch: () => Promise.reject(new Error("no network in test")),
  setTimeout, Promise, Object, Array, Set, Map, JSON, String, Number,
};
vm.createContext(ctx);
// `window` must be the context's own global object, so `window.X = ...` in the
// page script and a bare `X` reference resolve to the same slot.
vm.runInContext("globalThis.window = globalThis;", ctx);

// Load the real data files the page depends on.
vm.runInContext(fs.readFileSync(new URL("../mascot-icons.js", import.meta.url), "utf8"), ctx);
vm.runInContext(fs.readFileSync(new URL("../mascot-categories.js", import.meta.url), "utf8"), ctx);
vm.runInContext(code, ctx);

let fail = 0;
const check = (n, c, d = "") => { if (!c) { console.log("  FAIL", n, d); fail++; } else console.log("  ok  ", n, d); };
// Top-level `const`/`function` in a vm context are lexical bindings, not sandbox
// properties, so reach them by evaluating inside the context.
const ev = (expr) => vm.runInContext(expr, ctx);

check("ALL_CATEGORIES populated", ev("ALL_CATEGORIES.length") > 20, ev("ALL_CATEGORIES.length") + " categories");
check("categoryFor('mammal')", ev('categoryFor("mammal")') === "mammal");
check("categoryFor('mammals') alias", ev('categoryFor("mammals")') === "mammal");
check("categoryFor('Bears') is not a category", ev('categoryFor("bears")') === null);
check("normalizeMascot plural", ev('normalizeMascot("Eagles") === normalizeMascot("Eagle")'));

// Fire the load handler so chips/datalist get built.
const load = mapStub._handlers.load;
if (load) { try { await load(); } catch {} }
check("datalist filled", els["category-list"].children.length === ev("ALL_CATEGORIES.length") + 1,
      els["category-list"].children.length + " options (categories + uncategorized)");
check("quick chips rendered", els["chips"].children.length === 9, els["chips"].children.length + " chips");
check("uncategorized chip present",
      els["chips"].children.some((b) => b.dataset.cat === "uncategorized"));

// Category filter must produce a cats-based expression, text filter a mascot-based one.
ev('applyMascotFilter("mammal")');
check("category filter targets cats", JSON.stringify(filtersSet["osm-symbol"]).includes('"cats"'),
      JSON.stringify(filtersSet["osm-symbol"]));
ev('applyMascotFilter("husky")');
check("text filter targets mascot", JSON.stringify(filtersSet["osm-symbol"]).includes('"mascot"'),
      JSON.stringify(filtersSet["osm-symbol"]));
ev('applyMascotFilter("uncategorized")');
check("uncategorized filter targets empty cats",
      JSON.stringify(filtersSet["osm-symbol"]) === '["==",["coalesce",["get","cats"],""],""]',
      JSON.stringify(filtersSet["osm-symbol"]));
check("uncategorized is not treated as a category", ev('categoryFor("uncategorized")') === null);

ev('applyMascotFilter("")');
check("empty term clears filter", filtersSet["osm-symbol"] === null);

// --- leg slider ---
check("legs default to inactive", ev("legsActive") === false);
check("no leg filter while inactive", ev("legsFilterExpr()") === null);

// Arm the slider the way the checkbox handler does.
ev("legsActive = true; legsWanted = 4;");
check("4-leg filter is an equality test",
      JSON.stringify(ev("legsFilterExpr()")) === '["==",["coalesce",["get","legs"],-1],4]',
      JSON.stringify(ev("legsFilterExpr()")));
ev("legsWanted = 8;");
check("8 means 8-or-more",
      JSON.stringify(ev("legsFilterExpr()")) === '[">=",["coalesce",["get","legs"],-1],8]',
      JSON.stringify(ev("legsFilterExpr()")));

// Legs must COMBINE with a category filter, not replace it.
ev("legsWanted = 4;");
ev('applyMascotFilter("mammal")');
const combined = JSON.stringify(filtersSet["osm-symbol"]);
check("legs combine with category", combined.startsWith('["all"') &&
      combined.includes('"cats"') && combined.includes('"legs"'), combined);

// Objects (legs === -1) must never match a leg query.
check("objects excluded at 0 legs",
      ev("legsWanted = 0; legsMatch({legs: -1})") === false);
check("snakes included at 0 legs", ev("legsMatch({legs: 0})") === true);

ev("legsActive = false;");
ev('applyMascotFilter("")');

// --- unique filter ---
check("unique defaults to inactive", ev("uniqueActive") === false);
check("no unique filter while inactive", ev("uniqueFilterExpr()") === null);

ev("uniqueActive = true;");
check("unique filter tests shared === 1",
      JSON.stringify(ev("uniqueFilterExpr()")) === '["==",["coalesce",["get","shared"],0],1]',
      JSON.stringify(ev("uniqueFilterExpr()")));
check("uniqueMatch accepts a one-off", ev("uniqueMatch({shared: 1})") === true);
check("uniqueMatch rejects a shared mascot", ev("uniqueMatch({shared: 9})") === false);
check("uniqueMatch rejects an unstamped feature", ev("uniqueMatch({})") === false);

// Unique must COMBINE with legs and with a category, not replace them.
ev("legsActive = true; legsWanted = 4;");
ev('applyMascotFilter("mammal")');
const triple = JSON.stringify(filtersSet["osm-symbol"]);
check("unique combines with legs and category",
      triple.startsWith('["all"') && triple.includes('"cats"') &&
      triple.includes('"legs"') && triple.includes('"shared"'), triple);

ev("uniqueActive = false; legsActive = false;");
ev('applyMascotFilter("")');
check("all filters cleared", filtersSet["osm-symbol"] === null);

console.log(fail ? `\n${fail} FAILURES` : "\nall wiring checks passed");
process.exit(fail ? 1 : 0);
