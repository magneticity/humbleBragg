export const MAX_FORMULA_QUERY_LENGTH = 120;

export function buildCodSearchPlans(query) {
  const formula = normalizeFormulaQuery(query);
  return [{
    mode: "formula",
    body: { formula: formula.hillSpaced, submit: "Search" },
    normalizedFormulaKey: formula.key
  }, {
    mode: "formula",
    body: { formula: formula.hillCompact, submit: "Search" },
    normalizedFormulaKey: formula.key
  }];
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

export function normalizeFormulaQuery(query) {
  const composition = parseFormulaComposition(query);
  const normalized = reduceComposition(composition);
  return {
    composition: normalized,
    key: normalizedFormulaKey(normalized),
    hillSpaced: formatHillFormula(normalized, { spaced: true }),
    hillCompact: formatHillFormula(normalized, { spaced: false })
  };
}

export function filterCodResultsByFormula(results, formulaKey) {
  return results.filter((result) => {
    try {
      return normalizedFormulaKey(reduceComposition(parseFormulaComposition(result.formula))) === formulaKey;
    } catch {
      return false;
    }
  });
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

function parseFormulaComposition(formula) {
  const cleaned = String(formula ?? "").trim().replace(/\s+/g, "");
  if (!cleaned) {
    throw new Error("Enter a chemical formula such as Y3 Fe5 O12.");
  }
  if (cleaned.length > MAX_FORMULA_QUERY_LENGTH) {
    throw new Error(`Formula search is limited to ${MAX_FORMULA_QUERY_LENGTH} characters.`);
  }
  if (/[^A-Za-z0-9.+-]/.test(cleaned)) {
    throw new Error("Formula search accepts element symbols and numeric stoichiometries only.");
  }

  const composition = new Map();
  const tokenPattern = /([A-Z][a-z]?)(\d+(?:\.\d+)?|\.\d+)?/g;
  let parsedLength = 0;
  let match = null;
  while ((match = tokenPattern.exec(cleaned)) !== null) {
    if (match.index !== parsedLength) {
      throw new Error(`Could not parse formula near "${cleaned.slice(parsedLength)}".`);
    }
    parsedLength += match[0].length;
    const element = match[1];
    const countText = match[2] ?? "1";
    const fraction = decimalStringToFraction(countText);
    const existing = composition.get(element) ?? { numerator: 0, denominator: 1 };
    composition.set(element, addFractions(existing, fraction));
  }

  if (parsedLength !== cleaned.length || composition.size === 0) {
    throw new Error(`Could not parse formula "${formula}".`);
  }

  return composition;
}

function reduceComposition(composition) {
  const denominators = [...composition.values()].map((value) => value.denominator);
  const commonDenominator = denominators.reduce((acc, value) => lcm(acc, value), 1);
  const integerCounts = [...composition.entries()].map(([element, value]) => ({
    element,
    count: (value.numerator * commonDenominator) / value.denominator
  }));
  const divisor = integerCounts.reduce((acc, entry) => gcd(acc, Math.abs(entry.count)), 0) || 1;
  const reduced = integerCounts
    .map((entry) => ({ element: entry.element, count: entry.count / divisor }));
  const hasCarbon = compositionHasCarbon(reduced);
  return reduced.sort((left, right) => {
    const leftRank = hillOrderRank(left.element, hasCarbon);
    const rightRank = hillOrderRank(right.element, hasCarbon);
    return leftRank - rightRank || left.element.localeCompare(right.element);
  });
}

function normalizedFormulaKey(composition) {
  return composition.map((entry) => `${entry.element}:${entry.count}`).join("|");
}

function formatHillFormula(composition, { spaced = true } = {}) {
  return composition
    .map((entry) => `${entry.element}${entry.count === 1 ? "" : entry.count}`)
    .join(spaced ? " " : "");
}

function compositionHasCarbon(composition) {
  return composition.some((entry) => entry.element === "C");
}

function hillOrderRank(element, hasCarbon) {
  if (hasCarbon) {
    if (element === "C") return 0;
    if (element === "H") return 1;
    return 2;
  }
  return 0;
}

function decimalStringToFraction(value) {
  const text = String(value);
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) {
    throw new Error(`Invalid stoichiometry "${value}".`);
  }
  const [integerPart, fractionalPart = ""] = text.split(".");
  const digits = fractionalPart.length;
  const denominator = 10 ** digits;
  const numerator = Number((integerPart || "0") + fractionalPart);
  return simplifyFraction({ numerator, denominator });
}

function addFractions(left, right) {
  return simplifyFraction({
    numerator: left.numerator * right.denominator + right.numerator * left.denominator,
    denominator: left.denominator * right.denominator
  });
}

function simplifyFraction(fraction) {
  const divisor = gcd(Math.abs(fraction.numerator), Math.abs(fraction.denominator)) || 1;
  return {
    numerator: fraction.numerator / divisor,
    denominator: fraction.denominator / divisor
  };
}

function gcd(left, right) {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const next = a % b;
    a = b;
    b = next;
  }
  return a;
}

function lcm(left, right) {
  if (left === 0 || right === 0) return 0;
  return Math.abs(left * right) / gcd(left, right);
}
