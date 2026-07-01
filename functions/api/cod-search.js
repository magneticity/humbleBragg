import {
  buildCodSearchPlans,
  filterCodResultsByFormula,
  MAX_FORMULA_QUERY_LENGTH,
  normalizeFormulaQuery,
  parseCodSearchResults
} from "../../src/cod-search.js";
import { json } from "../_lib/http.js";
import { enforceRateLimit } from "../_lib/rate-limit.js";

const COD_RESULT_URL = "https://www.crystallography.net/cod/result.php";
const UPSTREAM_TIMEOUT_MS = 8000;
const RATE_LIMIT = { limit: 20, windowMs: 60_000 };

export async function onRequestGet(context) {
  const rateLimit = enforceRateLimit(context.request, "cod-search", RATE_LIMIT);
  if (!rateLimit.allowed) {
    return json(
      {
        error: "Too many COD searches. Please wait a moment and try again.",
        results: []
      },
      {
        status: 429,
        headers: {
          "retry-after": String(rateLimit.retryAfterSeconds),
          "cache-control": "no-store"
        }
      }
    );
  }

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
  if (query.length > MAX_FORMULA_QUERY_LENGTH * 2) {
    return json(
      {
        error: `Formula query is too long. Keep it under ${MAX_FORMULA_QUERY_LENGTH} formula characters.`,
        results: []
      },
      { status: 400 }
    );
  }

  let plans;
  let normalizedFormula;
  try {
    plans = buildCodSearchPlans(query);
    normalizedFormula = normalizeFormulaQuery(query);
  } catch (error) {
    return json(
      {
        error: error instanceof Error ? error.message : "Invalid COD formula query.",
        results: []
      },
      { status: 400 }
    );
  }
  const results = [];
  const seen = new Set();
  const searchedFormulas = [];

  for (const plan of plans) {
    const body = new URLSearchParams(plan.body);
    let response;
    try {
      response = await fetchWithTimeout(COD_RESULT_URL, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded"
        },
        body
      });
    } catch (error) {
      return json(
        {
          error: error.name === "TimeoutError"
            ? "COD search timed out. Please try again."
            : "COD search is temporarily unavailable.",
          results: []
        },
        { status: 504 }
      );
    }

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
  }, {
    headers: {
      "cache-control": "public, max-age=3600"
    }
  });
}

function clampInteger(value, min, max, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

async function fetchWithTimeout(resource, init) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(resource, {
      ...init,
      signal: controller.signal
    });
  } finally {
    clearTimeout(timeout);
  }
}
