import { buildCodSearchPlans, filterCodResultsByFormula, normalizeFormulaQuery, parseCodSearchResults } from "../../src/cod-search.js";

const COD_RESULT_URL = "https://www.crystallography.net/cod/result.php";

export async function onRequestGet(context) {
  const query = context.request.headers.get("x-cod-query")
    ?? new URL(context.request.url).searchParams.get("q")
    ?? "";
  const limit = clampInteger(new URL(context.request.url).searchParams.get("limit"), 1, 20, 12);

  if (!query.trim()) {
    return json(
      {
        error: "Missing COD search query.",
        results: []
      },
      { status: 400 }
    );
  }

  const plans = buildCodSearchPlans(query);
  const normalizedFormula = normalizeFormulaQuery(query);
  const results = [];
  const seen = new Set();
  const searchedFormulas = [];

  for (const plan of plans) {
    const body = new URLSearchParams(plan.body);
    const response = await fetch(COD_RESULT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded"
      },
      body
    });

    if (!response.ok) {
      return json(
        {
          error: `COD search failed with status ${response.status}.`,
          results: []
        },
        { status: 502 }
      );
    }

    searchedFormulas.push(plan.body.formula);
    const html = await response.text();
    const parsed = filterCodResultsByFormula(
      parseCodSearchResults(html, { limit: Math.max(limit * 4, limit) }),
      normalizedFormula.key
    );
    for (const result of parsed) {
      if (seen.has(result.id)) continue;
      seen.add(result.id);
      results.push(result);
      if (results.length >= limit) break;
    }
    if (results.length >= limit) break;
  }

  return json({
    query,
    normalizedFormula: normalizedFormula.hillSpaced,
    searchedFormulas,
    license: "COD data are dedicated to the public domain under CC0.",
    results
  });
}

function json(body, init = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=3600",
      ...(init.headers ?? {})
    }
  });
}

function clampInteger(value, min, max, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}
