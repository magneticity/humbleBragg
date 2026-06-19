const buckets = new Map();

export function enforceRateLimit(request, scope, { limit, windowMs }) {
  const now = Date.now();
  const clientIp = clientAddress(request);
  const key = `${scope}:${clientIp}`;
  const bucket = buckets.get(key) ?? [];
  const fresh = bucket.filter((timestamp) => now - timestamp < windowMs);

  if (fresh.length >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - fresh[0])) / 1000));
    buckets.set(key, fresh);
    return {
      allowed: false,
      retryAfterSeconds
    };
  }

  fresh.push(now);
  buckets.set(key, fresh);
  pruneOldBuckets(now, windowMs);
  return {
    allowed: true,
    retryAfterSeconds: 0
  };
}

function clientAddress(request) {
  const direct = request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")
    ?? request.headers.get("x-real-ip");
  if (!direct) return "anonymous";
  return direct.split(",")[0].trim() || "anonymous";
}

function pruneOldBuckets(now, windowMs) {
  if (buckets.size < 500) return;
  for (const [key, timestamps] of buckets.entries()) {
    const fresh = timestamps.filter((timestamp) => now - timestamp < windowMs);
    if (fresh.length === 0) buckets.delete(key);
    else buckets.set(key, fresh);
  }
}
