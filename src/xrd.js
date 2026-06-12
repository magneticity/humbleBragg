const DEG_TO_RAD = Math.PI / 180;

export const FORM_FACTOR_COEFFICIENTS = {
  H: {
    a: [0.489918, 0.262003, 0.196767, 0.049879],
    b: [20.6593, 7.74039, 49.5519, 2.20159],
    c: 0.001305
  },
  C: {
    a: [2.31, 1.02, 1.5886, 0.865],
    b: [20.8439, 10.2075, 0.5687, 51.6512],
    c: 0.2156
  },
  N: {
    a: [12.2126, 3.1322, 2.0125, 1.1663],
    b: [0.0057, 9.8933, 28.9975, 0.5826],
    c: -11.529
  },
  O: {
    a: [3.0485, 2.2868, 1.5463, 0.867],
    b: [13.2771, 5.7011, 0.3239, 32.9089],
    c: 0.2508
  },
  Al: {
    a: [6.4202, 1.9002, 1.5936, 1.9646],
    b: [3.0387, 0.7426, 31.5472, 85.0886],
    c: 1.1151
  },
  Si: {
    a: [6.2915, 3.0353, 1.9891, 1.541],
    b: [2.4386, 32.3337, 0.6785, 81.6937],
    c: 1.1407
  },
  P: {
    a: [6.4345, 4.1791, 1.78, 1.4908],
    b: [1.9067, 27.157, 0.526, 68.1645],
    c: 1.1149
  },
  S: {
    a: [6.9053, 5.2034, 1.4379, 1.5863],
    b: [1.4679, 22.2151, 0.2536, 56.172],
    c: 0.8669
  },
  Fe: {
    a: [11.7695, 7.3573, 3.5222, 2.3045],
    b: [4.7611, 0.3072, 15.3535, 76.8805],
    c: 1.0369
  },
  Cu: {
    a: [13.338, 7.1676, 5.6158, 1.6735],
    b: [3.5828, 0.247, 11.3966, 64.8126],
    c: 1.191
  },
  Zn: {
    a: [14.0743, 7.0318, 5.1652, 2.41],
    b: [3.2655, 0.2333, 10.3163, 58.7097],
    c: 1.3041
  },
  Ag: {
    a: [19.2808, 16.6885, 4.8045, 1.0463],
    b: [0.6446, 7.4726, 24.6605, 99.8156],
    c: 5.179
  }
};

export function parseAtoms(text) {
  return text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [rawElement, x, y, z, ...options] = line.split(/\s+/);
      if (!rawElement || x === undefined || y === undefined || z === undefined) {
        throw new Error(`Atom line ${index + 1} should be: Element x y z [B=value] [fp=value] [fpp=value]`);
      }
      const { element, charge } = parseElementToken(rawElement);
      if (!FORM_FACTOR_COEFFICIENTS[element]) {
        throw new Error(`Unknown or unsupported element "${rawElement}" on atom line ${index + 1}`);
      }
      const position = [Number(x), Number(y), Number(z)];
      if (position.some((value) => !Number.isFinite(value))) {
        throw new Error(`Atom line ${index + 1} has invalid fractional coordinates`);
      }
      return {
        element,
        charge,
        x: position[0],
        y: position[1],
        z: position[2],
        ...parseAtomOptions(options, index + 1)
      };
    });
}

export function expandAtoms(atoms, { structureMode = "full-basis", spaceGroup = "P1" } = {}) {
  return prepareStructure(atoms, { structureMode, spaceGroup }).atoms;
}

export function prepareStructure(atoms, { structureMode = "full-basis", spaceGroup = "P1" } = {}) {
  if (structureMode === "full-basis") {
    return {
      atoms,
      inputAtomCount: atoms.length,
      generatedAtomCount: atoms.length,
      duplicateAtomCount: 0
    };
  }
  const operations = symmetryOperations(spaceGroup);
  const expanded = new Map();
  let generatedAtomCount = 0;

  for (const atom of atoms) {
    for (const operation of operations) {
      generatedAtomCount += 1;
      const position = applySymmetryOperation([atom.x, atom.y, atom.z], operation);
      const key = [
        atom.element,
        atom.charge,
        roundedFraction(position[0]),
        roundedFraction(position[1]),
        roundedFraction(position[2])
      ].join("|");
      if (!expanded.has(key)) {
        expanded.set(key, {
          ...atom,
          x: position[0],
          y: position[1],
          z: position[2]
        });
      }
    }
  }

  const expandedAtoms = [...expanded.values()].sort((a, b) => {
    return a.element.localeCompare(b.element) || a.x - b.x || a.y - b.y || a.z - b.z;
  });
  return {
    atoms: expandedAtoms,
    inputAtomCount: atoms.length,
    generatedAtomCount,
    duplicateAtomCount: generatedAtomCount - expandedAtoms.length
  };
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

export function energyKeVFromWavelength(wavelength) {
  return 12.398419843320026 / wavelength;
}

export function atomicFormFactor(element, s) {
  const coefficients = FORM_FACTOR_COEFFICIENTS[element];
  if (!coefficients) {
    throw new Error(`Unknown or unsupported element "${element}"`);
  }
  return coefficients.a.reduce((sum, coefficient, index) => {
    return sum + coefficient * Math.exp(-coefficients.b[index] * s ** 2);
  }, coefficients.c);
}

export function atomicScatteringFactor(atom, s) {
  const debyeWaller = Math.exp(-(atom.bIso ?? 0) * s ** 2);
  return {
    real: atomicFormFactor(atom.element, s) * debyeWaller + (atom.fp ?? 0),
    imaginary: atom.fpp ?? 0
  };
}

export function structureFactorMagnitude(atoms, h, k, l, cell) {
  let real = 0;
  let imaginary = 0;
  const s = cell ? 1 / (2 * dSpacing(cell, h, k, l)) : 0;
  for (const atom of atoms) {
    const f = atomicScatteringFactor(atom, s);
    const phase = 2 * Math.PI * (h * atom.x + k * atom.y + l * atom.z);
    real += f.real * Math.cos(phase) - f.imaginary * Math.sin(phase);
    imaginary += f.real * Math.sin(phase) + f.imaginary * Math.cos(phase);
  }
  return Math.hypot(real, imaginary);
}

export function simulateXrd(options) {
  if (options.mode === "single-crystal") {
    return simulateSingleCrystalPattern(options);
  }
  if (options.mode === "single-crystal-theta-2theta") {
    return simulateSingleCrystalThetaTwoThetaPattern(options);
  }
  return simulatePowderPattern(options);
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

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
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

export function simulateSingleCrystalPattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  orientation,
  rockingAcceptance
}) {
  const peaks = [];
  const [ar, br, cr] = reciprocalVectors(cell);
  const incident = [1, 0, 0];
  const acceptance = rockingAcceptance ?? 0.35;

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLab = rotateVector(gCrystal, orientation);
        const gLength = length(gLab);
        const d = 1 / gLength;
        const twoTheta = twoThetaFromD(d, wavelength);
        if (twoTheta === null || twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const targetCosine = -wavelength * gLength / 2;
        if (targetCosine < -1 || targetCosine > 1) continue;

        const actualCosine = dot(scale(gLab, 1 / gLength), incident);
        const angularError = Math.abs(Math.acos(clamp(actualCosine, -1, 1)) - Math.acos(clamp(targetCosine, -1, 1))) / DEG_TO_RAD;
        if (angularError > acceptance) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = sf ** 2;
        if (baseIntensity < 1e-8) continue;

        const acceptanceWeight = Math.exp(-0.5 * (angularError / Math.max(acceptance / 2.354820045, 0.001)) ** 2);
        const scattered = add(scale(incident, 1 / wavelength), gLab);
        peaks.push({
          h,
          k,
          l,
          d,
          twoTheta,
          intensity: baseIntensity * acceptanceWeight,
          relativeIntensity: baseIntensity * acceptanceWeight,
          multiplicity: 1,
          angularError,
          detectorAzimuth: Math.atan2(scattered[2], scattered[1]) / DEG_TO_RAD
        });
      }
    }
  }

  peaks.sort((a, b) => a.twoTheta - b.twoTheta || a.angularError - b.angularError);
  const maxIntensity = Math.max(...peaks.map((peak) => peak.intensity), 1);
  for (const peak of peaks) {
    peak.relativeIntensity = 100 * peak.intensity / maxIntensity;
  }

  return {
    peaks,
    profile: profileFromPeaks(peaks, twoThetaMin, twoThetaMax, fwhm)
  };
}

export function simulateSingleCrystalThetaTwoThetaPattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  orientation,
  rockingAcceptance
}) {
  const peaks = [];
  const [ar, br, cr] = reciprocalVectors(cell);
  const scanDirection = [0, 0, 1];
  const acceptance = rockingAcceptance ?? 0.35;

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLab = rotateVector(gCrystal, orientation);
        const gLength = length(gLab);
        const d = 1 / gLength;
        const twoTheta = twoThetaFromD(d, wavelength);
        if (twoTheta === null || twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const angularError = Math.acos(clamp(dot(scale(gLab, 1 / gLength), scanDirection), -1, 1)) / DEG_TO_RAD;
        if (angularError > acceptance) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = sf ** 2;
        if (baseIntensity < 1e-8) continue;

        const acceptanceWeight = Math.exp(-0.5 * (angularError / Math.max(acceptance / 2.354820045, 0.001)) ** 2);
        peaks.push({
          h,
          k,
          l,
          d,
          twoTheta,
          intensity: baseIntensity * acceptanceWeight,
          relativeIntensity: baseIntensity * acceptanceWeight,
          multiplicity: 1,
          angularError,
          detectorAzimuth: 0
        });
      }
    }
  }

  peaks.sort((a, b) => a.twoTheta - b.twoTheta || a.angularError - b.angularError);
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

function parseElementToken(rawElement) {
  const match = rawElement.match(/^([A-Za-z]{1,2})(?:(\d*)([+-])|([+-])(\d*))?$/);
  if (!match) {
    return { element: normalizeElementSymbol(rawElement), charge: 0 };
  }
  const element = normalizeElementSymbol(match[1]);
  const sign = match[3] ?? match[4];
  const magnitudeText = match[2] ?? match[5] ?? "";
  const magnitude = magnitudeText === "" ? 1 : Number(magnitudeText);
  const charge = sign === "+" ? magnitude : sign === "-" ? -magnitude : 0;
  return { element, charge };
}

function normalizeElementSymbol(symbol) {
  return symbol.slice(0, 1).toUpperCase() + symbol.slice(1).toLowerCase();
}

function parseAtomOptions(options, lineNumber) {
  const parsed = {
    bIso: 0,
    fp: 0,
    fpp: 0
  };
  for (const option of options) {
    const [rawKey, rawValue] = option.split("=");
    const key = rawKey?.toLowerCase();
    const value = Number(rawValue);
    if (!key || rawValue === undefined || !Number.isFinite(value)) {
      throw new Error(`Atom line ${lineNumber} has invalid option "${option}"`);
    }
    if (key === "b" || key === "biso") parsed.bIso = value;
    else if (key === "fp" || key === "fprime") parsed.fp = value;
    else if (key === "fpp" || key === "fdprime") parsed.fpp = value;
    else throw new Error(`Atom line ${lineNumber} has unknown option "${option}"`);
  }
  return parsed;
}

function symmetryOperations(spaceGroup) {
  if (spaceGroup === "P1") return [{ matrix: identityMatrix(), translation: [0, 0, 0] }];
  if (spaceGroup === "Pm-3m") return combineOperations(cubicPointOperations(), [[0, 0, 0]]);
  if (spaceGroup === "Fm-3m") return combineOperations(cubicPointOperations(), faceCenteredTranslations());
  if (spaceGroup === "Fd-3m") return combineOperations(cubicPointOperations(), diamondTranslations());
  throw new Error(`Unsupported space group "${spaceGroup}"`);
}

function combineOperations(matrices, translations) {
  const operations = [];
  for (const matrix of matrices) {
    for (const translation of translations) {
      operations.push({ matrix, translation });
    }
  }
  return operations;
}

function identityMatrix() {
  return [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];
}

function cubicPointOperations() {
  const operations = [];
  const permutations = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0]
  ];
  const signs = [-1, 1];
  for (const permutation of permutations) {
    for (const sx of signs) {
      for (const sy of signs) {
        for (const sz of signs) {
          const matrix = [
            [0, 0, 0],
            [0, 0, 0],
            [0, 0, 0]
          ];
          matrix[0][permutation[0]] = sx;
          matrix[1][permutation[1]] = sy;
          matrix[2][permutation[2]] = sz;
          operations.push(matrix);
        }
      }
    }
  }
  return operations;
}

function faceCenteredTranslations() {
  return [
    [0, 0, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.5, 0.5, 0]
  ];
}

function diamondTranslations() {
  const translations = [];
  for (const centering of faceCenteredTranslations()) {
    translations.push(centering);
    translations.push(wrapFractionVector(add(centering, [0.25, 0.25, 0.25])));
  }
  return translations;
}

function applySymmetryOperation(position, operation) {
  const rotated = [
    dot(operation.matrix[0], position),
    dot(operation.matrix[1], position),
    dot(operation.matrix[2], position)
  ];
  return wrapFractionVector(add(rotated, operation.translation));
}

function wrapFractionVector(vector) {
  return vector.map(wrapFraction);
}

function wrapFraction(value) {
  const wrapped = value - Math.floor(value);
  return Math.abs(wrapped - 1) < 1e-9 || Math.abs(wrapped) < 1e-9 ? 0 : wrapped;
}

function roundedFraction(value) {
  return wrapFraction(value).toFixed(8);
}

function rotateVector(point, orientation = {}) {
  const roll = (orientation.roll ?? 0) * DEG_TO_RAD;
  const pitch = (orientation.pitch ?? 0) * DEG_TO_RAD;
  const yaw = (orientation.yaw ?? 0) * DEG_TO_RAD;
  let [x, y, z] = point;

  [y, z] = [y * Math.cos(roll) - z * Math.sin(roll), y * Math.sin(roll) + z * Math.cos(roll)];
  [x, z] = [x * Math.cos(pitch) + z * Math.sin(pitch), -x * Math.sin(pitch) + z * Math.cos(pitch)];
  [x, y] = [x * Math.cos(yaw) - y * Math.sin(yaw), x * Math.sin(yaw) + y * Math.cos(yaw)];
  return [x, y, z];
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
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
