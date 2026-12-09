import { enforceRateLimit } from "../_lib/rate-limit.js";
import { json } from "../_lib/http.js";
import { fetchCodText } from "../_lib/cod-upstream.js";

const RATE_LIMIT = { limit: 60, windowMs: 60_000 };

export async function onRequestGet(context) {
  const rateLimit = enforceRateLimit(context.request, "cod-cif", RATE_LIMIT);
  if (!rateLimit.allowed) {
    return json({ error: "Too many COD CIF requests. Please wait a moment and try again." }, {
      status: 429,
      headers: {
        "retry-after": String(rateLimit.retryAfterSeconds),
        "cache-control": "no-store"
      }
    });
  }

  const id = new URL(context.request.url).searchParams.get("id") ?? "";
  if (!/^\d{1,12}$/.test(id)) {
    return json({ error: "Invalid COD entry id." }, { status: 400 });
  }

  let cifText;
  try {
    ({ body: cifText } = await fetchCodText(
      `${id}.cif`,
      (body) => /^(?:\s*#[^\n]*\n)*\s*data_\S+/i.test(body)
    ));
  } catch (error) {
    return json(
      { error: error.name === "TimeoutError"
        ? "COD CIF fetch timed out. Please try again."
        : "COD CIF import is temporarily unavailable. Please try again later." },
      { status: 503, headers: { "cache-control": "no-store" } }
    );
  }

  return new Response(cifText, {
    headers: {
      "content-type": "chemical/x-cif; charset=utf-8",
      "cache-control": "public, max-age=86400"
    }
  });
}
