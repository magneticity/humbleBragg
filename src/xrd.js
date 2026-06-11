const DEG_TO_RAD = Math.PI / 180;

export const ATOMIC_NUMBERS = {
  H: 1,
  C: 6,
  N: 7,
  O: 8,
  Al: 13,
  Si: 14,
  P: 15,
  S: 16,
  Ti: 22,
  Fe: 26,
  Cu: 29,
  Zn: 30,
  Sr: 38,
  Zr: 40,
  Ag: 47,
  Ba: 56,
  W: 74,
  Au: 79,
  Pb: 82
};

export function parseAtoms(text) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [element, x, y, z] = line.split(/\s+/);
      if (!element || x === undefined || y === undefined || z === undefined) {
        throw new Error(`Atom line ${index + 1} should be: Element x y z`);
      }
      return {
        element,
        x: Number(x),
        y: Number(y),
        z: Number(z)
      };
    });
}

export function latticeVectors(cell) {
  const alpha = cell.alpha * DEG_TO_RAD;
  const beta = cell.beta * DEG_TO_RAD;
  const gamma = cell.gamma * DEG_TO_RAD;
  const ax = [cell.a, 0, 0];
  const bx = [cell.b * Math.cos(gamma), cell.b * Math.sin(gamma), 0];
  const cx = [
    cell.c * Math.cos(beta),
    cell.c * (Math.cos(alpha) - Math.cos(beta) * Math.cos(gamma)) / Math.sin(gamma),
    0
  ];
  const czSquared = cell.c ** 2 - cx[0] ** 2 - cx[1] ** 2;
  cx[2] = Math.sqrt(Math.max(0, czSquared));
  return [ax, bx, cx];
}

export function reciprocalVectors(cell) {
  const [a, b, c] = latticeVectors(cell);
  const volume = dot(a, cross(b, c));
  return [
    scale(cross(b, c), 1 / volume),
    scale(cross(c, a), 1 / volume),
    scale(cross(a, b), 1 / volume)
  ];
}

export function dSpacing(cell, h, k, l) {
  const [ar, br, cr] = reciprocalVectors(cell);
  const g = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
  return 1 / length(g);
}

export function twoThetaFromD(d, wavelength) {
  const ratio = wavelength / (2 * d);
  if (ratio <= 0 || ratio > 1) return null;
  return 2 * Math.asin(ratio) / DEG_TO_RAD;
}

export function structureFactorMagnitude(atoms, h, k, l) {
  let real = 0;
  let imaginary = 0;
  for (const atom of atoms) {
    const f = ATOMIC_NUMBERS[atom.element] ?? 10;
    const phase = 2 * Math.PI * (h * atom.x + k * atom.y + l * atom.z);
    real += f * Math.cos(phase);
    imaginary += f * Math.sin(phase);
  }
  return Math.hypot(real, imaginary);
}

export function simulatePowderPattern({ cell, atoms, wavelength, twoThetaMin, twoThetaMax, maxIndex, fwhm }) {
  const groups = new Map();

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const d = dSpacing(cell, h, k, l);
        const twoTheta = twoThetaFromD(d, wavelength);
        if (twoTheta === null || twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l);
        const intensity = sf ** 2;
        if (intensity < 1e-8) continue;

        const key = twoTheta.toFixed(5);
        const existing = groups.get(key);
        if (existing) {
          existing.intensity += intensity;
          existing.relativeIntensity = existing.intensity;
          existing.multiplicity += 1;
          if (canonicalScore(h, k, l) < canonicalScore(existing.h, existing.k, existing.l)) {
            existing.h = h;
            existing.k = k;
            existing.l = l;
          }
        } else {
          groups.set(key, {
            h,
            k,
            l,
            d,
            twoTheta,
            intensity,
            relativeIntensity: intensity,
            multiplicity: 1
          });
        }
      }
    }
  }

  const peaks = [...groups.values()];
  peaks.sort((a, b) => a.twoTheta - b.twoTheta);
  const maxIntensity = Math.max(...peaks.map((peak) => peak.intensity), 1);
  for (const peak of peaks) {
    peak.relativeIntensity = 100 * peak.intensity / maxIntensity;
  }

  return {
    peaks,
    profile: profileFromPeaks(peaks, twoThetaMin, twoThetaMax, fwhm)
  };
}

export function profileFromPeaks(peaks, min, max, fwhm, points = 1800) {
  const sigma = fwhm / 2.354820045;
  const step = (max - min) / (points - 1);
  const profile = [];
  let maxY = 0;

  for (let i = 0; i < points; i += 1) {
    const x = min + i * step;
    let y = 0;
    for (const peak of peaks) {
      const delta = x - peak.twoTheta;
      y += peak.relativeIntensity * Math.exp(-0.5 * (delta / sigma) ** 2);
    }
    maxY = Math.max(maxY, y);
    profile.push({ x, y });
  }

  return profile.map((point) => ({
    x: point.x,
    y: maxY > 0 ? 100 * point.y / maxY : 0
  }));
}

function canonicalScore(h, k, l) {
  const absSum = Math.abs(h) + Math.abs(k) + Math.abs(l);
  const negativeCount = [h, k, l].filter((value) => value < 0).length;
  return absSum * 1000 + negativeCount * 100 + Math.abs(h) * 10 + Math.abs(k) + Math.abs(l) / 10;
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function scale(vector, scalar) {
  return vector.map((value) => value * scalar);
}

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function length(vector) {
  return Math.hypot(vector[0], vector[1], vector[2]);
}
