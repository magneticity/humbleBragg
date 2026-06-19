export function buildCodSearchPlans(query) {
  const normalized = query.trim();
  if (!normalized) return [];

  const plans = [];
  if (looksLikeFormula(normalized)) {
    plans.push({
      mode: "formula",
      body: { formula: normalized, submit: "Search" }
    });
  }

  const [text1, text2] = splitTextQuery(normalized);
  if (text1) {
    plans.push({
      mode: "text",
      body: { text1, text2, submit: "Search" }
    });
  }

  const seen = new Set();
  return plans.filter((plan) => {
    const key = JSON.stringify(plan);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function parseCodSearchResults(html, { limit = 12 } = {}) {
  const rows = [...html.matchAll(/<tr>\s*<td align="center">[\s\S]*?<\/tr>/g)];
  const results = [];

  for (const rowMatch of rows) {
    if (results.length >= limit) break;
    const row = rowMatch[0];
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((match) => match[1]);
    if (cells.length < 7) continue;

    const idMatch = cells[0].match(/<a href="(\d+)\.html">(\d+)<\/a>/);
    const cifMatch = cells[1].match(/<a href="([^"]+\.cif)">CIF<\/a>/);
    if (!idMatch || !cifMatch) continue;

    const cellLines = splitHtmlLines(cells[4]);
    const bibliographyLines = splitHtmlLines(cells[6]);
    const title = bibliographyLines[1] ?? bibliographyLines[0] ?? "";
    const citation = bibliographyLines.slice(2).join(" ").trim();

    results.push({
      id: idMatch[2],
      cifUrl: absoluteCodUrl(cifMatch[1]),
      entryUrl: absoluteCodUrl(`${idMatch[2]}.html`),
      formula: cleanHtmlText(cells[2]),
      spaceGroup: cleanHtmlText(cells[3]),
      cellParameters: {
        lengths: cellLines[0] ?? "",
        angles: cellLines[1] ?? ""
      },
      volume: cleanHtmlText(cells[5]),
      title,
      citation,
      bibliography: bibliographyLines.join(" ").trim()
    });
  }

  return results;
}

export function cleanHtmlText(html) {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function splitTextQuery(query) {
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length === 0) return ["", ""];
  if (words.length === 1) return [words[0], ""];
  return [words[0], words[1]];
}

function looksLikeFormula(query) {
  if (/\s/.test(query)) return false;
  if (/[^A-Za-z0-9().+\-]/.test(query)) return false;
  return /[A-Z]/.test(query) && /[a-z0-9]/.test(query);
}

function splitHtmlLines(html) {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function absoluteCodUrl(path) {
  return new URL(path, "https://www.crystallography.net/cod/").toString();
}

function decodeHtmlEntities(text) {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, codePoint) => String.fromCodePoint(Number(codePoint)))
    .replace(/&#x([0-9a-f]+);/gi, (_, codePoint) => String.fromCodePoint(parseInt(codePoint, 16)));
}
