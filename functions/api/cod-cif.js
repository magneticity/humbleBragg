import { enforceRateLimit } from "../_lib/rate-limit.js";

const COD_CIF_BASE_URL = "https://www.crystallography.net/cod/";
const UPSTREAM_TIMEOUT_MS = 8000;
const RATE_LIMIT = { limit: 60, windowMs: 60_000 };

export async function onRequestGet(context) {
  const rateLimit = enforceRateLimit(context.request, "cod-cif", RATE_LIMIT);
  if (!rateLimit.allowed) {
    return new Response("Too many COD CIF requests. Please wait a moment and try again.", {
      status: 429,
      headers: {
        "retry-after": String(rateLimit.retryAfterSeconds),
        "cache-control": "no-store"
      }
    });
  }

  const id = new URL(context.request.url).searchParams.get("id") ?? "";
  if (!/^\d{1,12}$/.test(id)) {
    return new Response("Invalid COD entry id.", { status: 400 });
  }

  let response;
  try {
    response = await fetchWithTimeout(`${COD_CIF_BASE_URL}${id}.cif`);
  } catch (error) {
    return new Response(
      error.name === "TimeoutError"
        ? "COD CIF fetch timed out. Please try again."
        : "COD CIF import is temporarily unavailable.",
      { status: 504 }
    );
  }
  if (!response.ok) {
    return new Response(`Failed to fetch COD CIF (${response.status}).`, { status: 502 });
  }

  const cifText = await response.text();
  return new Response(cifText, {
    headers: {
      "content-type": "chemical/x-cif; charset=utf-8",
      "cache-control": "public, max-age=86400"
    }
  });
}

async function fetchWithTimeout(resource, init = {}) {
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
