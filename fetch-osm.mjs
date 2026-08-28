// Pull all schools/universities that have a `mascot` tag worldwide from the
// QLever OSM-planet SPARQL endpoint and cache them as GeoJSON for the demo.
//
//   node fetch-osm.mjs
//
// Writes data/osm-qlever.geojson. Re-run to refresh the cache.

import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ENDPOINT = "https://qlever.dev/api/osm-planet";

const QUERY = `
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
SELECT ?school ?name ?mascot ?mascot_iconography ?centroid WHERE {
  ?school osmkey:mascot ?mascot.
  ?school geo:hasGeometry/geo:asWKT ?geometry .
  { ?school osmkey:amenity "school". } UNION { ?school osmkey:amenity "university". }
  BIND(geof:centroid(?geometry) AS ?centroid)
  OPTIONAL { ?school osmkey:name ?name . }
  OPTIONAL { ?school osmkey:mascot:iconography ?mascot_iconography . }
}`;

// "https://www.openstreetmap.org/node/1006677201" -> "node/1006677201"
function osmId(uri) {
  const m = /openstreetmap\.org\/(node|way|relation)\/(\d+)/.exec(uri || "");
  return m ? `${m[1]}/${m[2]}` : "";
}

// "POINT(-134.429961 58.305164)" -> [-134.429961, 58.305164]
function parsePoint(wkt) {
  const m = /POINT\(([-\d.]+)\s+([-\d.]+)\)/.exec(wkt || "");
  if (!m) return null;
  return [parseFloat(m[1]), parseFloat(m[2])];
}

const val = (b, k) => (b[k] ? b[k].value : "");

async function main() {
  console.log("Querying QLever…");
  const res = await fetch(ENDPOINT + "?query=" + encodeURIComponent(QUERY), {
    headers: { Accept: "application/sparql-results+json" },
  });
  if (!res.ok) throw new Error(`QLever HTTP ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const bindings = json.results.bindings;

  const features = [];
  let skipped = 0;
  for (const b of bindings) {
    const coords = parsePoint(val(b, "centroid"));
    if (!coords) { skipped++; continue; }
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: coords },
      properties: {
        name: val(b, "name") || "(unnamed school)",
        mascot: val(b, "mascot"),
        "mascot:iconography": val(b, "mascot_iconography"),
        osm_id: osmId(val(b, "school")),
      },
    });
  }

  const fc = {
    type: "FeatureCollection",
    name: "OSM mascots (QLever osm-planet cache)",
    features,
  };

  const out = join(dirname(fileURLToPath(import.meta.url)), "data", "osm-qlever.geojson");
  await writeFile(out, JSON.stringify(fc));
  console.log(`Wrote ${features.length} features to ${out}` + (skipped ? ` (${skipped} skipped, no geometry)` : ""));
}

main().catch((e) => { console.error(e); process.exit(1); });
