import test from "node:test";
import assert from "node:assert/strict";
import { buildCodSearchPlans, parseCodSearchResults } from "../src/cod-search.js";

test("COD search plan uses formula mode for formula-like queries and text mode otherwise", () => {
  assert.deepEqual(buildCodSearchPlans("Fe2O3"), [
    { mode: "formula", body: { formula: "Fe2O3", submit: "Search" } },
    { mode: "text", body: { text1: "Fe2O3", text2: "", submit: "Search" } }
  ]);
  assert.deepEqual(buildCodSearchPlans("yttrium iron"), [
    { mode: "text", body: { text1: "yttrium", text2: "iron", submit: "Search" } }
  ]);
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
