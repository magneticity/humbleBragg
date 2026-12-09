import test from "node:test";
import assert from "node:assert/strict";
import { onRequestGet as searchCod } from "../functions/api/cod-search.js";
import { onRequestGet as importCodCif } from "../functions/api/cod-cif.js";
import { buildCodSearchPlans, filterCodResultsByFormula, MAX_FORMULA_QUERY_LENGTH, normalizeFormulaQuery, parseCodSearchResults } from "../src/cod-search.js";

test("COD search plans normalize formulas and preserve equivalent stoichiometry", () => {
  assert.deepEqual(buildCodSearchPlans("Y0.15 Fe0.25 O0.6"), [
    { mode: "formula", body: { formula: "Fe5 O12 Y3", submit: "Search" }, normalizedFormulaKey: "Fe:5|O:12|Y:3" },
    { mode: "formula", body: { formula: "Fe5O12Y3", submit: "Search" }, normalizedFormulaKey: "Fe:5|O:12|Y:3" }
  ]);
  assert.deepEqual(normalizeFormulaQuery("Y3 Fe5 O12"), normalizeFormulaQuery("Y0.15 Fe0.25 O0.6"));
});

test("COD search result parser extracts ids, CIF links, and metadata rows", () => {
  const results = parseCodSearchResults(`
    <table id="result_table" class="information">
      <tr>
        <th>header</th>
      </tr>
      <tr>
        <td align="center"><a href="1000233.html">1000233</a></td>
        <td><a href="1000233.cif">CIF</a></td>
        <td>Ba Cu Fe O5 Y</td>
        <td><a href="result.php?spacegroup=P%204%20m%20m">P 4 m m</a></td>
        <td>3.867; 3.867; 7.656<br/>90; 90; 90</td>
        <td>114.5</td>
        <td>Er Rakho, L; Michel, C<br/>Y Ba Cu Fe O~5+d~<br/><i>Journal of Solid State Chemistry</i></td>
      </tr>
    </table>
  `);

  assert.equal(results.length, 1);
  assert.deepEqual(results[0], {
    id: "1000233",
    cifUrl: "https://www.crystallography.net/cod/1000233.cif",
    entryUrl: "https://www.crystallography.net/cod/1000233.html",
    formula: "Ba Cu Fe O5 Y",
    spaceGroup: "P 4 m m",
    cellParameters: {
      lengths: "3.867; 3.867; 7.656",
      angles: "90; 90; 90"
    },
    volume: "114.5",
    title: "Y Ba Cu Fe O~5+d~",
    citation: "Journal of Solid State Chemistry",
    bibliography: "Er Rakho, L; Michel, C Y Ba Cu Fe O~5+d~ Journal of Solid State Chemistry"
  });
});

test("COD search result filtering keeps only exact reduced-composition matches", () => {
  const query = normalizeFormulaQuery("Y3 Fe5 O12");
  const filtered = filterCodResultsByFormula([
    { id: "1", formula: "Fe5 O12 Y3" },
    { id: "2", formula: "Fe10 O24 Y6" },
    { id: "3", formula: "Fe2 O3" },
    { id: "4", formula: "Y0.15 Fe0.25 O0.6" }
  ], query.key);

  assert.deepEqual(filtered.map((result) => result.id), ["1", "2", "4"]);
});

test("formula normalization rejects excessively long queries", () => {
  assert.throws(
    () => normalizeFormulaQuery(`Fe${"1".repeat(MAX_FORMULA_QUERY_LENGTH + 1)}`),
    /limited to/
  );
});

test("COD routes return JSON service errors when upstream returns a gateway page", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("<html>Bad gateway</html>", {
    status: 502,
    headers: { "content-type": "text/html" }
  }));

  for (const [handler, path] of [
    [searchCod, "cod-search?q=Si"],
    [importCodCif, "cod-cif?id=1000233"]
  ]) {
    const response = await handler({ request: new Request(`https://example.test/api/${path}`) });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match((await response.json()).error, /temporarily unavailable/);
  }
});

test("COD search and CIF import fall back to Granada when the primary server fails", async (t) => {
  const cif = "# COD record\ndata_1000233\n_cell_length_a 4.0\n";
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    if (url.hostname === "www.crystallography.net") throw new TypeError("Connection refused");
    assert.equal(url.hostname, "qiserver.ugr.es");
    if (url.pathname === "/cod/1000233.cif") return new Response(cif);
    assert.equal(url.pathname, "/cod/result.php");
    assert.equal(url.searchParams.get("formula"), "Si");
    return new Response(`
      <table id="result_table">
        <tr>
          <td align="center"><a href="1000233.html">1000233</a></td>
          <td><a href="1000233.cif">CIF</a></td>
          <td>Si</td><td>P 1</td><td>4; 4; 4</td><td>64</td><td>Silicon</td>
        </tr>
      </table>
    `);
  });

  const searchResponse = await searchCod({
    request: new Request("https://example.test/api/cod-search?q=Si")
  });
  assert.equal(searchResponse.status, 200);
  const { results } = await searchResponse.json();
  assert.equal(results.length, 1);
  assert.equal(results[0].cifUrl, "https://qiserver.ugr.es/cod/1000233.cif");

  const cifResponse = await importCodCif({
    request: new Request("https://example.test/api/cod-cif?id=1000233")
  });
  assert.equal(cifResponse.status, 200);
  assert.equal(await cifResponse.text(), cif);
  assert.equal(fetch.mock.callCount(), 4);
});
