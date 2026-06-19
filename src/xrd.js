import { FORM_FACTOR_S_GRID, FORM_FACTOR_TABLE } from "./form-factor-data.js?v=20260619-1";

const DEG_TO_RAD = Math.PI / 180;

export const SUPPORTED_ELEMENTS = Object.freeze(Object.keys(FORM_FACTOR_TABLE));

export function parseCif(text) {
  const tokens = tokenizeCif(text);
  const tags = new Map();
  const loops = [];
  for (let index = 0; index < tokens.length;) {
    const token = tokens[index];
    if (token.toLowerCase() === "loop_") {
      index += 1;
      const headers = [];
      while (tokens[index]?.startsWith("_")) {
        headers.push(tokens[index]);
        index += 1;
      }
      const rows = [];
      while (index < tokens.length && tokens[index].toLowerCase() !== "loop_" && !tokens[index].startsWith("_") && headers.length > 0) {
        const row = [];
        for (let column = 0; column < headers.length; column += 1) {
          const value = tokens[index + column];
          if (value === undefined || value.toLowerCase() === "loop_" || value.startsWith("_")) {
            row.length = 0;
            break;
          }
          row.push(value);
        }
        if (row.length < headers.length) break;
        rows.push(row);
        index += headers.length;
      }
      loops.push({ headers, rows });
      continue;
    }
    if (token.startsWith("_")) {
      tags.set(token.toLowerCase(), tokens[index + 1] ?? "");
      index += 2;
      continue;
    }
    index += 1;
  }

  const cell = {
    a: cifNumber(requiredCifTag(tags, "_cell_length_a")),
    b: cifNumber(requiredCifTag(tags, "_cell_length_b")),
    c: cifNumber(requiredCifTag(tags, "_cell_length_c")),
    alpha: cifNumber(requiredCifTag(tags, "_cell_angle_alpha")),
    beta: cifNumber(requiredCifTag(tags, "_cell_angle_beta")),
    gamma: cifNumber(requiredCifTag(tags, "_cell_angle_gamma"))
  };
  if (Object.values(cell).some((value) => !Number.isFinite(value))) {
    throw new Error("CIF has invalid unit-cell parameters");
  }

  const rawSpaceGroup = tags.get("_space_group_name_h-m_alt")
    ?? tags.get("_symmetry_space_group_name_h-m")
    ?? tags.get("_space_group_it_number")
    ?? "P1";
  const spaceGroup = supportedSpaceGroupFromCif(rawSpaceGroup);
  const customSymmetryOperations = symmetryOperationsFromCifLoops(loops);
  const hasCustomSymmetry = customSymmetryOperations.length > 0;
  const unsupportedSpaceGroup = spaceGroup === "P1" && supportedSpaceGroupFromCif(rawSpaceGroup, false) === null;
  const atomLoop = loops.find((loop) => loop.headers.some((header) => header.toLowerCase() === "_atom_site_fract_x"));
  if (!atomLoop) throw new Error("CIF does not contain an _atom_site fractional-coordinate loop");

  const headerIndex = new Map(atomLoop.headers.map((header, index) => [header.toLowerCase(), index]));
  const elementColumn = headerIndex.get("_atom_site_type_symbol") ?? headerIndex.get("_atom_site_label");
  const xColumn = headerIndex.get("_atom_site_fract_x");
  const yColumn = headerIndex.get("_atom_site_fract_y");
  const zColumn = headerIndex.get("_atom_site_fract_z");
  if ([elementColumn, xColumn, yColumn, zColumn].some((index) => index === undefined)) {
    throw new Error("CIF atom loop must include element or label plus fractional x, y, z columns");
  }
  const bColumn = headerIndex.get("_atom_site_b_iso_or_equiv");

  const atomLines = atomLoop.rows.map((row, rowIndex) => {
    const element = elementFromCifAtom(row[elementColumn], rowIndex + 1);
    const coords = [row[xColumn], row[yColumn], row[zColumn]].map(cifNumber);
    if (coords.some((value) => !Number.isFinite(value))) {
      throw new Error(`CIF atom row ${rowIndex + 1} has invalid fractional coordinates`);
    }
    const options = [];
    if (bColumn !== undefined) {
      const bIso = cifNumber(row[bColumn]);
      if (Number.isFinite(bIso)) options.push(`B=${roundForInput(bIso)}`);
    }
    return [element, ...coords.map(roundForInput), ...options].join(" ");
  });

  return {
    cell,
    atomsText: atomLines.join("\n"),
    structureMode: spaceGroup === "P1" && !hasCustomSymmetry ? "full-basis" : "asymmetric-unit",
    spaceGroup,
    symmetryOperations: hasCustomSymmetry ? customSymmetryOperations : null,
    rawSpaceGroup: stripCifQuotes(String(rawSpaceGroup)),
    warnings: unsupportedSpaceGroup && !hasCustomSymmetry
      ? [`Unsupported CIF space group "${stripCifQuotes(String(rawSpaceGroup))}"; imported atom sites as P1.`]
      : []
  };
}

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
      if (!FORM_FACTOR_TABLE[element]) {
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

export function prepareStructure(atoms, { structureMode = "full-basis", spaceGroup = "P1", symmetryOperations: customSymmetryOperations = null } = {}) {
  if (structureMode === "full-basis") {
    return {
      atoms,
      inputAtomCount: atoms.length,
      generatedAtomCount: atoms.length,
      duplicateAtomCount: 0
    };
  }
  const operations = symmetryOperations(spaceGroup, customSymmetryOperations);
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

export function beamDirectionsForScan({
  scan = "theta-2theta",
  twoTheta = 0,
  omega = 0,
  theta = 0
} = {}) {
  const normalized = normalizedScan({ scan });
  if (normalized === "phi-2theta-chi") {
    const omegaRad = omega * DEG_TO_RAD;
    const thetaRad = theta * DEG_TO_RAD;
    const thetaChiRad = (twoTheta * DEG_TO_RAD) / 2;
    return {
      incident: [Math.cos(omegaRad), 0, -Math.sin(omegaRad)],
      outgoing: [
        Math.cos(thetaRad) * Math.cos(thetaChiRad),
        Math.cos(thetaRad) * Math.sin(thetaChiRad),
        Math.sin(thetaRad)
      ]
    };
  }

  if (normalized === "omega-2theta") {
    const omegaRad = omega * DEG_TO_RAD;
    const twoThetaRad = twoTheta * DEG_TO_RAD;
    return {
      incident: [Math.cos(omegaRad), 0, -Math.sin(omegaRad)],
      outgoing: [Math.cos(twoThetaRad - omegaRad), 0, Math.sin(twoThetaRad - omegaRad)]
    };
  }

  if (normalized === "rocking-curve") {
    const omegaRad = omega * DEG_TO_RAD;
    const detectorTwoThetaRad = twoTheta * DEG_TO_RAD;
    return {
      incident: [Math.cos(omegaRad), 0, -Math.sin(omegaRad)],
      outgoing: [Math.cos(detectorTwoThetaRad - omegaRad), 0, Math.sin(detectorTwoThetaRad - omegaRad)]
    };
  }

  const thetaRad = (twoTheta * DEG_TO_RAD) / 2;
  return {
    incident: [Math.cos(thetaRad), 0, -Math.sin(thetaRad)],
    outgoing: [Math.cos(thetaRad), 0, Math.sin(thetaRad)]
  };
}

export function momentumTransferForScan({
  scan = "theta-2theta",
  twoTheta = 0,
  wavelength = 1,
  omega = 0,
  theta = 0
} = {}) {
  const { incident, outgoing } = beamDirectionsForScan({ scan, twoTheta, omega, theta });
  const q = scale(add(outgoing, scale(incident, -1)), 1 / wavelength);
  return {
    qx: q[0],
    qy: q[1],
    qz: q[2],
    qxy: Math.hypot(q[0], q[1]),
    qMagnitude: length(q)
  };
}

export function atomicFormFactor(element, s) {
  const values = FORM_FACTOR_TABLE[element];
  if (!values) {
    throw new Error(`Unknown or unsupported element "${element}"`);
  }
  if (s <= FORM_FACTOR_S_GRID[0]) return values[0];
  const lastIndex = FORM_FACTOR_S_GRID.length - 1;
  if (s >= FORM_FACTOR_S_GRID[lastIndex]) return values[lastIndex];

  const step = FORM_FACTOR_S_GRID[1] - FORM_FACTOR_S_GRID[0];
  const lowerIndex = Math.floor((s - FORM_FACTOR_S_GRID[0]) / step);
  const lowerS = FORM_FACTOR_S_GRID[lowerIndex];
  const fraction = (s - lowerS) / step;
  return values[lowerIndex] + fraction * (values[lowerIndex + 1] - values[lowerIndex]);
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
  const mode = normalizedMode(options.mode);
  const scan = normalizedScan(options);
  if (scan === "pole-figure") {
    return simulatePoleFigure({ ...options, mode, scan });
  }
  if (mode === "single-crystal" && scan === "omega-2theta") {
    return simulateSingleCrystalPattern(options);
  }
  if (mode === "single-crystal" && scan === "rocking-curve") {
    return simulateSingleCrystalRockingCurve(options);
  }
  if (mode === "single-crystal" && scan === "phi-2theta-chi") {
    return simulateSingleCrystalInPlanePattern(options);
  }
  if (mode === "single-crystal" && scan === "theta-2theta") {
    return simulateSingleCrystalThetaTwoThetaPattern(options);
  }
  if (mode === "textured-powder") {
    return simulateTexturedPolycrystalPattern({ ...options, scan });
  }
  return simulatePowderScanPattern({ ...options, scan });
}

export function simulatePoleFigure({
  cell,
  atoms,
  wavelength,
  orientation = {},
  mode = "powder",
  lorentzPolarization,
  rockingAcceptance,
  poleFigure = {}
}) {
  const h = Math.round(poleFigure.h ?? 0);
  const k = Math.round(poleFigure.k ?? 0);
  const l = Math.round(poleFigure.l ?? 1);
  const requestedPsiMax = Number.isFinite(poleFigure.requestedPsiMax) ? poleFigure.requestedPsiMax : (poleFigure.psiMax ?? 85);
  const psiMax = clamp(poleFigure.psiMax ?? 85, 0, 90);
  const phiCount = 144;
  const psiCount = Math.max(24, Math.round(psiMax) + 1);
  const normalizedModeValue = normalizedMode(mode);
  const sigma = Math.max((rockingAcceptance ?? 1) / 2.354820045, 0.25);
  const textureStrength = clamp(orientation.texture ?? 0, 0, 1);
  const familyReflections = poleFigureFamilyReflections({
    cell,
    atoms,
    wavelength,
    lorentzPolarization,
    orientation,
    h,
    k,
    l,
    mode: normalizedModeValue
  });
  const referenceReflection = familyReflections[0] ?? null;
  const cells = [];
  let maxIntensity = 0;

  for (let psiIndex = 0; psiIndex < psiCount; psiIndex += 1) {
    const psi = psiCount === 1 ? 0 : (psiMax * psiIndex) / (psiCount - 1);
    for (let phiIndex = 0; phiIndex < phiCount; phiIndex += 1) {
      const phi = (360 * phiIndex) / phiCount;
      const direction = poleDirection(phi, psi);
      let intensity = 0;

      for (const reflection of familyReflections) {
        if (reflection.baseIntensity <= 1e-10) continue;
        if (normalizedModeValue === "single-crystal") {
          const angularError = Math.acos(clamp(dot(direction, reflection.gLab), -1, 1)) / DEG_TO_RAD;
          intensity += reflection.baseIntensity * Math.exp(-0.5 * (angularError / sigma) ** 2);
        } else if (normalizedModeValue === "textured-powder") {
          const positiveWeight = orientationDistributionWeight(reflection.gDirection, direction, orientation);
          const negativeWeight = orientationDistributionWeight(reflection.gDirection, scale(direction, -1), orientation);
          const textureWeight = 0.5 * (positiveWeight + negativeWeight);
          intensity += reflection.baseIntensity * ((1 - textureStrength) + textureStrength * textureWeight);
        } else {
          intensity += reflection.baseIntensity;
        }
      }

      maxIntensity = Math.max(maxIntensity, intensity);
      cells.push({
        phi,
        psi,
        phiIndex,
        psiIndex,
        intensity
      });
    }
  }

  for (const cellPoint of cells) {
    cellPoint.relativeIntensity = maxIntensity > 0 ? 100 * cellPoint.intensity / maxIntensity : 0;
  }

  return {
    peaks: [],
    profile: [],
    poleFigure: {
      h,
      k,
      l,
      d: referenceReflection?.d ?? Infinity,
      braggTwoTheta: referenceReflection?.braggTwoTheta ?? null,
      psiMax,
      requestedPsiMax,
      phiCount,
      psiCount,
      cells,
      accessible: familyReflections.some((reflection) => reflection.baseIntensity > 1e-10),
      familyCount: familyReflections.length,
      familyMode: familyReflections.length > 1 ? "family" : "single",
      psiClamped: requestedPsiMax > psiMax + 1e-9
    }
  };
}

export function simulateReciprocalMap({ cell, atoms, maxIndex, orientation = null }) {
  const points = [];
  const [ar, br, cr] = reciprocalVectors(cell);

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;
        const qCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const q = orientation ? rotateVector(qCrystal, orientation) : qCrystal;
        const intensity = structureFactorMagnitude(atoms, h, k, l, cell) ** 2;
        if (!Number.isFinite(intensity) || intensity < 1e-8) continue;
        points.push({
          h,
          k,
          l,
          qx: q[0],
          qy: q[1],
          qz: q[2],
          qxy: Math.hypot(q[0], q[1]),
          qMagnitude: length(q),
          intensity,
          relativeIntensity: intensity
        });
      }
    }
  }

  points.sort((a, b) => b.intensity - a.intensity || canonicalScore(a.h, a.k, a.l) - canonicalScore(b.h, b.k, b.l));
  const maxIntensity = points.length > 0 ? Math.max(...points.map((point) => point.intensity)) : 1;
  for (const point of points) {
    point.relativeIntensity = 100 * point.intensity / maxIntensity;
  }

  return { points };
}

export function simulateTexturedReciprocalIntensityMap({
  cell,
  atoms,
  maxIndex,
  orientation = {},
  scan = "theta-2theta",
  qExtent = 2,
  gridSize = 160
}) {
  const axisKeys = scan === "phi-2theta-chi" ? ["qx", "qy"] : ["qx", "qz"];
  const [ar, br, cr] = reciprocalVectors(cell);
  const texturedOrientation = {
    ...orientation,
    matrix: orientation.matrix ?? orientationMatrix(orientation)
  };
  const angleSampleCount = Math.max(96, Math.min(192, gridSize * 2));
  const sampledDirections = [];
  for (let index = 0; index < angleSampleCount; index += 1) {
    const angle = (2 * Math.PI * index) / angleSampleCount;
    sampledDirections.push(axisKeys[1] === "qy"
      ? [Math.cos(angle), Math.sin(angle), 0]
      : [Math.cos(angle), 0, Math.sin(angle)]);
  }
  const reflections = [];

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;
        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLength = length(gCrystal);
        const baseIntensity = structureFactorMagnitude(atoms, h, k, l, cell) ** 2;
        if (!Number.isFinite(baseIntensity) || baseIntensity < 1e-8 || gLength < 1e-10) continue;
        reflections.push({
          gDirection: scale(gCrystal, 1 / gLength),
          gLength,
          baseIntensity,
          directionalWeights: sampledDirections.map((direction) => {
            return orientationDistributionWeight(
              scale(gCrystal, 1 / gLength),
              direction,
              texturedOrientation,
              { spinSamples: 12 }
            );
          })
        });
      }
    }
  }
  reflections.sort((left, right) => left.gLength - right.gLength);

  const cells = [];
  const sigmaQ = Math.max((2 * qExtent) / Math.max(gridSize - 1, 1), 0.01);
  const sigmaCutoff = 5;
  let maxIntensity = 0;

  for (let yi = 0; yi < gridSize; yi += 1) {
    const y = -qExtent + (2 * qExtent * yi) / Math.max(gridSize - 1, 1);
    for (let xi = 0; xi < gridSize; xi += 1) {
      const x = -qExtent + (2 * qExtent * xi) / Math.max(gridSize - 1, 1);
      const qVector = axisKeys[1] === "qy" ? [x, y, 0] : [x, 0, y];
      const qLength = length(qVector);
      if (qLength < 1e-10) {
        cells.push({ x, y, intensity: 0 });
        continue;
      }

      const qDirection = scale(qVector, 1 / qLength);
      const directionAngle = axisKeys[1] === "qy" ? Math.atan2(qDirection[1], qDirection[0]) : Math.atan2(qDirection[2], qDirection[0]);
      const wrappedAngle = directionAngle < 0 ? directionAngle + 2 * Math.PI : directionAngle;
      const directionIndex = Math.min(
        angleSampleCount - 1,
        Math.round((wrappedAngle / (2 * Math.PI)) * (angleSampleCount - 1))
      );
      let intensity = 0;
      const minLength = qLength - sigmaCutoff * sigmaQ;
      const maxLength = qLength + sigmaCutoff * sigmaQ;
      const startIndex = lowerBoundReflections(reflections, minLength);
      const endIndex = upperBoundReflections(reflections, maxLength);
      for (let index = startIndex; index < endIndex; index += 1) {
        const reflection = reflections[index];
        const radialWeight = Math.exp(-0.5 * ((qLength - reflection.gLength) / sigmaQ) ** 2);
        const textureWeight = reflection.directionalWeights[directionIndex];
        const contribution = reflection.baseIntensity * textureWeight * radialWeight;
        intensity += contribution;
      }

      maxIntensity = Math.max(maxIntensity, intensity);
      cells.push({ x, y, intensity });
    }
  }

  for (const cellPoint of cells) {
    cellPoint.relativeIntensity = maxIntensity > 0 ? 100 * cellPoint.intensity / maxIntensity : 0;
  }

  return {
    axisKeys,
    qExtent,
    gridSize,
    cells
  };
}

function lowerBoundReflections(reflections, target) {
  let low = 0;
  let high = reflections.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (reflections[middle].gLength < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function upperBoundReflections(reflections, target) {
  let low = 0;
  let high = reflections.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (reflections[middle].gLength <= target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function simulatePowderScanPattern(options) {
  const scan = normalizedScan(options);
  if (scan === "theta-2theta") return simulatePowderPattern(options);
  return simulateTexturedPolycrystalPattern({
    ...options,
    scan,
    orientation: {
      ...(options.orientation ?? {}),
      texture: 0
    }
  });
}

export function simulateTexturedPolycrystalPattern(options) {
  const {
    twoThetaMin,
    twoThetaMax,
    fwhm,
    orientation = {},
    scan = "theta-2theta"
  } = options;
  const textureStrength = clamp(orientation.texture ?? 0, 0, 1);
  if (scan === "theta-2theta") {
    return simulateTexturedThetaTwoThetaPattern({ ...options, textureStrength });
  }
  if (scan === "omega-2theta") {
    return simulateTexturedFixedIncidentPattern({ ...options, textureStrength });
  }
  if (scan === "rocking-curve") {
    return simulateTexturedRockingCurve({ ...options, textureStrength });
  }
  if (scan === "phi-2theta-chi") {
    return simulateTexturedInPlanePattern({ ...options, textureStrength });
  }

  const components = [];
  const randomWeight = 1 - textureStrength;
  if (randomWeight > 0) {
    const randomSamples = randomOrientationSamples(orientation);
    const randomScale = randomWeight / randomSamples.reduce((sum, sample) => sum + sample.weight, 0);
    for (const sample of randomSamples) {
      const result = simulateSingleCrystalliteForScan({
        ...options,
        scan,
        orientation: sample.orientation
      });
      for (const peak of result.peaks) {
        const intensity = peak.intensity * sample.weight * randomScale;
        if (intensity < 1e-10) continue;
        components.push({
          ...peak,
          intensity,
          relativeIntensity: intensity,
          component: "random-crystallite",
          crystalliteWeight: sample.weight
        });
      }
    }
  }

  const samples = crystalliteOrientationSamples(orientation);
  const texturedWeight = textureStrength / samples.reduce((sum, sample) => sum + sample.weight, 0);
  for (const sample of samples) {
    const result = simulateSingleCrystalliteForScan({
      ...options,
      scan,
      orientation: sample.orientation
    });
    for (const peak of result.peaks) {
      const intensity = peak.intensity * sample.weight * texturedWeight;
      if (intensity < 1e-10) continue;
      components.push({
        ...peak,
        intensity,
        relativeIntensity: intensity,
        component: "crystallite",
        crystalliteWeight: sample.weight
      });
    }
  }

  components.sort((a, b) => a.twoTheta - b.twoTheta || canonicalScore(a.h, a.k, a.l) - canonicalScore(b.h, b.k, b.l));
  const maxIntensity = Math.max(...components.map((peak) => peak.intensity), 1);
  for (const peak of components) {
    peak.relativeIntensity = 100 * peak.intensity / maxIntensity;
  }

  return {
    peaks: components,
    profile: profileFromPeaks(components, twoThetaMin, twoThetaMax, fwhm)
  };
}

function simulateTexturedThetaTwoThetaPattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  lorentzPolarization,
  orientation = {},
  textureStrength
}) {
  const groups = new Map();
  const [ar, br, cr] = reciprocalVectors(cell);

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLength = length(gCrystal);
        const d = 1 / gLength;
        const twoTheta = twoThetaFromD(d, wavelength);
        if (twoTheta === null || twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = correctedIntensity(sf ** 2, twoTheta, { lorentzPolarization });
        if (baseIntensity < 1e-8) continue;

        const textureWeight = orientationDistributionWeight(scale(gCrystal, 1 / gLength), [0, 0, 1], orientation);
        const orientationWeight = (1 - textureStrength) + textureStrength * textureWeight;
        const intensity = baseIntensity * orientationWeight;
        if (intensity < 1e-10) continue;

        const key = twoTheta.toFixed(5);
        const existing = groups.get(key);
        if (existing) {
          existing.intensity += intensity;
          existing.relativeIntensity = existing.intensity;
          existing.multiplicity += 1;
          existing.textureWeight += textureWeight;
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
            multiplicity: 1,
            component: "texture-weighted",
            textureWeight
          });
        }
      }
    }
  }

  const peaks = [...groups.values()];
  for (const peak of peaks) {
    peak.textureWeight /= peak.multiplicity;
  }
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

function simulateTexturedFixedIncidentPattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  lorentzPolarization,
  orientation = {},
  textureStrength,
  omega = 0
}) {
  const groups = new Map();
  const [ar, br, cr] = reciprocalVectors(cell);

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLength = length(gCrystal);
        const d = 1 / gLength;
        const twoTheta = twoThetaFromD(d, wavelength);
        if (twoTheta === null || twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = correctedIntensity(sf ** 2, twoTheta, { lorentzPolarization });
        if (baseIntensity < 1e-8) continue;

        const qDirection = omegaTwoThetaScatteringDirection(twoTheta, omega);
        const textureWeight = orientationDistributionWeight(scale(gCrystal, 1 / gLength), qDirection, orientation);
        const orientationWeight = (1 - textureStrength) + textureStrength * textureWeight;
        const intensity = baseIntensity * orientationWeight;
        if (intensity < 1e-10) continue;

        addTextureWeightedPeak(groups, {
          h,
          k,
          l,
          d,
          twoTheta,
          intensity,
          textureWeight,
          detectorAzimuth: Math.atan2(qDirection[2], qDirection[1]) / DEG_TO_RAD
        });
      }
    }
  }

  return texturedPatternFromGroups(groups, twoThetaMin, twoThetaMax, fwhm);
}

function simulateTexturedInPlanePattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  lorentzPolarization,
  orientation = {},
  textureStrength,
  omega = 0,
  theta = 0
}) {
  const groups = new Map();
  const [ar, br, cr] = reciprocalVectors(cell);
  const omegaRad = omega * DEG_TO_RAD;
  const thetaRad = theta * DEG_TO_RAD;
  const incident = [Math.cos(omegaRad), 0, -Math.sin(omegaRad)];
  const inPlaneDenominator = 2 * Math.cos(thetaRad) * Math.cos(omegaRad);
  if (Math.abs(inPlaneDenominator) < 1e-10) {
    return { peaks: [], profile: profileFromPeaks([], twoThetaMin, twoThetaMax, fwhm) };
  }

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLength = length(gCrystal);
        const d = 1 / gLength;
        const targetCosChi = (
          Math.cos(thetaRad) ** 2
          + Math.cos(omegaRad) ** 2
          + (Math.sin(thetaRad) + Math.sin(omegaRad)) ** 2
          - (wavelength * gLength) ** 2
        ) / inPlaneDenominator;
        if (targetCosChi < -1 || targetCosChi > 1) continue;

        for (const sign of [-1, 1]) {
          const thetaChi = sign * Math.acos(clamp(targetCosChi, -1, 1)) / DEG_TO_RAD;
          const twoThetaChi = 2 * thetaChi;
          if (twoThetaChi < twoThetaMin || twoThetaChi > twoThetaMax) continue;

          const chiRad = thetaChi * DEG_TO_RAD;
          const outgoing = [
            Math.cos(thetaRad) * Math.cos(chiRad),
            Math.cos(thetaRad) * Math.sin(chiRad),
            Math.sin(thetaRad)
          ];
          const q = scale(add(outgoing, scale(incident, -1)), 1 / wavelength);
          const qLength = length(q);
          if (qLength === 0) continue;

          const scatteringTwoTheta = Math.acos(clamp(dot(incident, outgoing), -1, 1)) / DEG_TO_RAD;
          const sf = structureFactorMagnitude(atoms, h, k, l, cell);
          const baseIntensity = correctedIntensity(sf ** 2, scatteringTwoTheta, { lorentzPolarization });
          if (baseIntensity < 1e-8) continue;

          const qDirection = scale(q, 1 / qLength);
          const textureWeight = orientationDistributionWeight(scale(gCrystal, 1 / gLength), qDirection, orientation);
          const orientationWeight = (1 - textureStrength) + textureStrength * textureWeight;
          const intensity = baseIntensity * orientationWeight;
          if (intensity < 1e-10) continue;

          addTextureWeightedPeak(groups, {
            h,
            k,
            l,
            d,
            twoTheta: twoThetaChi,
            intensity,
            textureWeight,
            detectorAzimuth: thetaChi,
            scatteringTwoTheta
          });
        }
      }
    }
  }

  return texturedPatternFromGroups(groups, twoThetaMin, twoThetaMax, fwhm);
}

function addTextureWeightedPeak(groups, peak) {
  const key = peak.twoTheta.toFixed(5);
  const existing = groups.get(key);
  if (existing) {
    existing.intensity += peak.intensity;
    existing.relativeIntensity = existing.intensity;
    existing.multiplicity += 1;
    existing.textureWeight += peak.textureWeight;
    if (canonicalScore(peak.h, peak.k, peak.l) < canonicalScore(existing.h, existing.k, existing.l)) {
      Object.assign(existing, {
        h: peak.h,
        k: peak.k,
        l: peak.l,
        d: peak.d,
        detectorAzimuth: peak.detectorAzimuth,
        scatteringTwoTheta: peak.scatteringTwoTheta
      });
    }
    return;
  }

  groups.set(key, {
    ...peak,
    relativeIntensity: peak.intensity,
    multiplicity: 1,
    component: "texture-weighted"
  });
}

function texturedPatternFromGroups(groups, twoThetaMin, twoThetaMax, fwhm) {
  const peaks = [...groups.values()];
  for (const peak of peaks) {
    peak.textureWeight /= peak.multiplicity;
  }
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

function simulateSingleCrystalliteForScan(options) {
  if (options.scan === "omega-2theta") return simulateSingleCrystalPattern(options);
  if (options.scan === "rocking-curve") return simulateSingleCrystalRockingCurve(options);
  if (options.scan === "phi-2theta-chi") return simulateSingleCrystalInPlanePattern(options);
  return simulateSingleCrystalThetaTwoThetaPattern(options);
}

function simulateTexturedRockingCurve(options) {
  const {
    cell,
    atoms,
    wavelength,
    twoThetaMin,
    twoThetaMax,
    maxIndex,
    orientation = {},
    rockingAcceptance,
    lorentzPolarization,
    detectorTwoTheta = 69.1
  } = options;
  const textureStrength = clamp(options.textureStrength ?? orientation.texture ?? 0, 0, 1);
  const [ar, br, cr] = reciprocalVectors(cell);
  const reflections = [];
  const qTarget = momentumTransferForScan({
    scan: "rocking-curve",
    twoTheta: detectorTwoTheta,
    omega: 0,
    wavelength
  }).qMagnitude;
  const sigmaDegrees = Math.max((rockingAcceptance ?? 0.35) / 2.354820045, 0.001);
  const sigmaQ = Math.max(qTarget * Math.sin(sigmaDegrees * DEG_TO_RAD), 1e-6);

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLength = length(gCrystal);
        if (gLength < 1e-10) continue;

        const d = 1 / gLength;
        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = correctedIntensity(sf ** 2, detectorTwoTheta, { lorentzPolarization });
        if (baseIntensity < 1e-8) continue;

        reflections.push({
          h,
          k,
          l,
          d,
          gLength,
          gDirection: scale(gCrystal, 1 / gLength),
          baseIntensity
        });
      }
    }
  }

  const omegaSamples = sampleRange(twoThetaMin, twoThetaMax, 720);
  const profileSamples = [];
  const bestPeaks = new Map();

  for (const omega of omegaSamples) {
    const q = momentumTransferForScan({
      scan: "rocking-curve",
      twoTheta: detectorTwoTheta,
      omega,
      wavelength
    });
    const qLab = [q.qx, q.qy, q.qz];
    const qLength = q.qMagnitude;
    if (qLength < 1e-10) {
      profileSamples.push({ x: omega, y: 0 });
      continue;
    }

    const qDirection = scale(qLab, 1 / qLength);
    let totalIntensity = 0;

    for (const reflection of reflections) {
      const radialError = Math.abs(reflection.gLength - qLength);
      const radialWeight = Math.exp(-0.5 * (radialError / sigmaQ) ** 2);
      if (radialWeight < 1e-6) continue;

      const textureWeight = orientationDistributionWeight(reflection.gDirection, qDirection, orientation);
      const orientationWeight = (1 - textureStrength) + textureStrength * textureWeight;
      const intensity = reflection.baseIntensity * orientationWeight * radialWeight;
      if (intensity < 1e-10) continue;
      totalIntensity += intensity;

      const key = `${reflection.h},${reflection.k},${reflection.l}`;
      const angularError = Math.acos(clamp(dot(reflection.gDirection, qDirection), -1, 1)) / DEG_TO_RAD;
      const existing = bestPeaks.get(key);
      if (!existing || intensity > existing.intensity) {
        bestPeaks.set(key, {
          h: reflection.h,
          k: reflection.k,
          l: reflection.l,
          d: reflection.d,
          twoTheta: omega,
          intensity,
          relativeIntensity: intensity,
          multiplicity: 1,
          angularError,
          textureWeight,
          detectorAzimuth: detectorTwoTheta,
          detectorTwoTheta,
          component: "texture-weighted"
        });
      }
    }

    profileSamples.push({ x: omega, y: totalIntensity });
  }

  const peaks = [...bestPeaks.values()].sort((a, b) => a.twoTheta - b.twoTheta || a.angularError - b.angularError);
  const maxPeakIntensity = Math.max(...peaks.map((peak) => peak.intensity), 1);
  for (const peak of peaks) {
    peak.relativeIntensity = 100 * peak.intensity / maxPeakIntensity;
  }

  return {
    peaks,
    profile: profileFromSamples(profileSamples)
  };
}

function rockingCurveOrientationSamples(orientation = {}) {
  const spread = Math.max(orientation.textureSpread ?? 0, 0);
  const baseMatrix = orientation.matrix ?? orientationMatrix(orientation);
  if (spread <= 1e-9) {
    return [{ orientation: { ...orientation, matrix: baseMatrix }, weight: 1 }];
  }

  if (spread >= 179.9) {
    return uniformOrientationSamples(orientation, { count: 320 });
  }

  const sigma = spread;
  const maxAngle = Math.min(179.9, Math.max(4 * sigma, sigma + 2));
  const shellCount = rockingCurveShellCount(sigma);
  const axisCount = rockingCurveAxisCount(sigma);
  const truncatedCdf = 1 - Math.exp(-0.5 * (maxAngle / sigma) ** 2);
  const samples = [{
    orientation: { ...orientation, matrix: baseMatrix },
    weight: Math.max(0.08, 1 / (shellCount + 1))
  }];
  const shellWeight = (1 - samples[0].weight) / shellCount;

  for (let shellIndex = 0; shellIndex < shellCount; shellIndex += 1) {
    const u = (shellIndex + 0.5) / shellCount;
    const angle = sigma * Math.sqrt(-2 * Math.log(Math.max(1 - u * truncatedCdf, 1e-12)));
    for (let axisIndex = 0; axisIndex < axisCount; axisIndex += 1) {
      const axis = fibonacciSphereDirection(axisIndex + shellIndex * axisCount, shellCount * axisCount);
      samples.push({
        orientation: {
          ...orientation,
          matrix: multiplyMatrices(axisAngleMatrix(axis, angle), baseMatrix)
        },
        weight: shellWeight / axisCount
      });
    }
  }

  return samples;
}

function rockingCurveShellCount(spread) {
  if (spread <= 2) return 10;
  if (spread <= 5) return 12;
  if (spread <= 12) return 14;
  if (spread <= 30) return 16;
  if (spread <= 60) return 18;
  return 20;
}

function rockingCurveAxisCount(spread) {
  if (spread <= 2) return 32;
  if (spread <= 5) return 36;
  if (spread <= 12) return 40;
  if (spread <= 30) return 48;
  if (spread <= 60) return 56;
  return 64;
}

function uniformOrientationSamples(orientation = {}, { count = 96 } = {}) {
  const samples = [];
  for (let index = 0; index < count; index += 1) {
    const axis = fibonacciSphereDirection(index, count);
    const angle = 360 * (((index * GOLDEN_RATIO_CONJUGATE) % 1 + 1) % 1);
    samples.push({
      orientation: {
        ...orientation,
        matrix: axisAngleMatrix(axis, angle)
      },
      weight: 1
    });
  }
  return samples;
}

export function crystalliteOrientationSamples(orientation = {}, { density = "simulation" } = {}) {
  const spread = Math.max(orientation.textureSpread ?? 0, 0);
  const baseMatrix = orientationMatrix(orientation);
  if (spread <= 1e-9) {
    return [{ orientation: { ...orientation, matrix: baseMatrix }, weight: 1 }];
  }

  const samples = [{ orientation: { ...orientation, matrix: baseMatrix }, weight: 1 }];
  const axes = density === "display" ? sphericalDisplaySampleAxes() : sphericalSampleAxes();
  const radii = density === "display"
    ? [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5].map((multiple) => Math.min(multiple * spread, 179.9))
    : [0.5, 1, 1.5, 2].map((multiple) => Math.min(multiple * spread, 179.9));
  for (const angle of radii) {
    const shellWeight = Math.exp(-0.5 * (angle / spread) ** 2);
    for (const axis of axes) {
      samples.push({
        orientation: {
          ...orientation,
          matrix: multiplyMatrices(axisAngleMatrix(axis, angle), baseMatrix)
        },
        weight: shellWeight / axes.length
      });
    }
  }
  return samples;
}

export function randomOrientationSamples(orientation = {}) {
  const samples = [];
  const pitchValues = [-60, 0, 60];
  const yawValues = [0, 60, 120, 180, 240, 300];
  for (const pitch of pitchValues) {
    for (const yaw of yawValues) {
      samples.push({
        orientation: {
          ...orientation,
          matrix: orientationMatrix({ ...orientation, roll: 0, pitch, yaw })
        },
        weight: Math.cos(Math.abs(pitch) * DEG_TO_RAD) || 0.5
      });
    }
  }
  return samples;
}

function sphericalSampleAxes() {
  const phi = (1 + Math.sqrt(5)) / 2;
  return [
    [0, 1, phi],
    [0, -1, phi],
    [0, 1, -phi],
    [0, -1, -phi],
    [1, phi, 0],
    [-1, phi, 0],
    [1, -phi, 0],
    [-1, -phi, 0],
    [phi, 0, 1],
    [-phi, 0, 1],
    [phi, 0, -1],
    [-phi, 0, -1]
  ].map((axis) => scale(axis, 1 / length(axis)));
}

const GOLDEN_RATIO_CONJUGATE = (Math.sqrt(5) - 1) / 2;

function fibonacciSphereDirection(index, count) {
  const y = 1 - 2 * ((index + 0.5) / count);
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = 2 * Math.PI * ((index * GOLDEN_RATIO_CONJUGATE) % 1);
  return [Math.cos(theta) * radius, y, Math.sin(theta) * radius];
}

function normalizeVector(vector) {
  const vectorLength = length(vector);
  return vectorLength > 1e-12 ? scale(vector, 1 / vectorLength) : [1, 0, 0];
}

function sphericalDisplaySampleAxes(count = 36) {
  const axes = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let index = 0; index < count; index += 1) {
    const y = 1 - (2 * index + 1) / count;
    const radius = Math.sqrt(Math.max(0, 1 - y ** 2));
    const theta = goldenAngle * index;
    axes.push([Math.cos(theta) * radius, y, Math.sin(theta) * radius]);
  }
  return axes;
}

function orientationMatrix(orientation = {}) {
  const roll = (orientation.roll ?? 0) * DEG_TO_RAD;
  const pitch = (orientation.pitch ?? 0) * DEG_TO_RAD;
  const yaw = (orientation.yaw ?? 0) * DEG_TO_RAD;
  const rollMatrix = [
    [1, 0, 0],
    [0, Math.cos(roll), -Math.sin(roll)],
    [0, Math.sin(roll), Math.cos(roll)]
  ];
  const pitchMatrix = [
    [Math.cos(pitch), 0, Math.sin(pitch)],
    [0, 1, 0],
    [-Math.sin(pitch), 0, Math.cos(pitch)]
  ];
  const yawMatrix = [
    [Math.cos(yaw), -Math.sin(yaw), 0],
    [Math.sin(yaw), Math.cos(yaw), 0],
    [0, 0, 1]
  ];
  return multiplyMatrices(yawMatrix, multiplyMatrices(pitchMatrix, rollMatrix));
}

function axisAngleMatrix(axis, angleDegrees) {
  const [x, y, z] = axis;
  const angle = angleDegrees * DEG_TO_RAD;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c]
  ];
}

function multiplyMatrices(left, right) {
  return left.map((row) => right[0].map((_, columnIndex) => {
    return row.reduce((sum, value, rowIndex) => sum + value * right[rowIndex][columnIndex], 0);
  }));
}

function multiplyMatrixVector(matrix, vector) {
  return matrix.map((row) => dot(row, vector));
}

function orientationDistributionWeight(gCrystalDirection, qDirection, orientation = {}, { spinSamples = 36 } = {}) {
  const spread = Math.max(orientation.textureSpread ?? 0, 0);
  if (spread >= 179.9) return 1;

  const preferredMatrix = orientation.matrix ?? orientationMatrix(orientation);
  const baseScatteringMatrix = rotationBetweenVectors(gCrystalDirection, qDirection);
  if (spread <= 1e-9) {
    const exactSpinSamples = Math.max(spinSamples * 20, 720);
    let minMisorientation = Infinity;
    for (let index = 0; index < exactSpinSamples; index += 1) {
      const spin = 360 * index / exactSpinSamples;
      const candidateMatrix = multiplyMatrices(axisAngleMatrix(qDirection, spin), baseScatteringMatrix);
      const misorientation = rotationAngle(multiplyMatrices(candidateMatrix, transposeMatrix(preferredMatrix)));
      minMisorientation = Math.min(minMisorientation, misorientation);
    }
    return minMisorientation <= 0.25 ? 1 : 0;
  }

  let weight = 0;
  for (let index = 0; index < spinSamples; index += 1) {
    const spin = 360 * index / spinSamples;
    const candidateMatrix = multiplyMatrices(axisAngleMatrix(qDirection, spin), baseScatteringMatrix);
    const misorientation = rotationAngle(multiplyMatrices(candidateMatrix, transposeMatrix(preferredMatrix)));
    weight += boundedGaussianRotationWeight(misorientation, spread);
  }
  return weight / spinSamples;
}

function omegaTwoThetaScatteringDirection(twoTheta, omega = 0) {
  const angle = twoTheta * DEG_TO_RAD;
  const omegaRad = omega * DEG_TO_RAD;
  const incident = [Math.cos(omegaRad), 0, -Math.sin(omegaRad)];
  const outgoing = [
    Math.cos(angle - omegaRad),
    0,
    Math.sin(angle - omegaRad)
  ];
  const q = add(outgoing, scale(incident, -1));
  const qLength = length(q);
  return qLength > 0 ? scale(q, 1 / qLength) : [0, 0, 1];
}

function rotationBetweenVectors(from, to) {
  const fromUnit = scale(from, 1 / length(from));
  const toUnit = scale(to, 1 / length(to));
  const axis = cross(fromUnit, toUnit);
  const axisLength = length(axis);
  const cosine = clamp(dot(fromUnit, toUnit), -1, 1);
  if (axisLength < 1e-10) {
    if (cosine > 0) return identityMatrix();
    return axisAngleMatrix(perpendicularAxis(fromUnit), 180);
  }
  return axisAngleMatrix(scale(axis, 1 / axisLength), Math.acos(cosine) / DEG_TO_RAD);
}

function perpendicularAxis(vector) {
  const reference = Math.abs(vector[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  return scale(cross(vector, reference), 1 / length(cross(vector, reference)));
}

function rotationAngle(matrix) {
  const trace = matrix[0][0] + matrix[1][1] + matrix[2][2];
  return Math.acos(clamp((trace - 1) / 2, -1, 1)) / DEG_TO_RAD;
}

function boundedGaussianRotationWeight(angleDegrees, spreadDegrees) {
  if (spreadDegrees <= 1e-9) return angleDegrees <= 1e-9 ? 1 : 0;
  if (spreadDegrees >= 179.9) return 1;

  const angle = angleDegrees * DEG_TO_RAD;
  const sigma = spreadDegrees * DEG_TO_RAD;
  const uniformLimit = Math.PI;
  const inverseVariance = Math.max(0, 1 / sigma ** 2 - 1 / uniformLimit ** 2);
  return Math.exp(-0.5 * angle ** 2 * inverseVariance);
}

function transposeMatrix(matrix) {
  return matrix[0].map((_, columnIndex) => matrix.map((row) => row[columnIndex]));
}

export function simulatePowderPattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  lorentzPolarization,
  orientation
}) {
  const groups = new Map();

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const d = dSpacing(cell, h, k, l);
        const twoTheta = twoThetaFromD(d, wavelength);
        if (twoTheta === null || twoTheta < twoThetaMin || twoTheta > twoThetaMax) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const intensity = correctedIntensity(sf ** 2, twoTheta, { lorentzPolarization });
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
  rockingAcceptance,
  lorentzPolarization,
  omega = 0
}) {
  const peaks = [];
  const [ar, br, cr] = reciprocalVectors(cell);
  const omegaRad = omega * DEG_TO_RAD;
  const incident = [Math.cos(omegaRad), 0, -Math.sin(omegaRad)];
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

        const q = momentumTransferForScan({
          scan: "omega-2theta",
          twoTheta,
          wavelength,
          omega
        });
        const qLab = [q.qx, q.qy, q.qz];
        const qLength = q.qMagnitude;
        if (qLength === 0) continue;

        const actualCosine = dot(scale(gLab, 1 / gLength), incident);
        const braggError = Math.abs(Math.acos(clamp(actualCosine, -1, 1)) - Math.acos(clamp(targetCosine, -1, 1))) / DEG_TO_RAD;
        const angularError = Math.acos(clamp(dot(scale(gLab, 1 / gLength), scale(qLab, 1 / qLength)), -1, 1)) / DEG_TO_RAD;
        const tolerance = Math.max(qLength * Math.sin(Math.max(acceptance, 0.001) * DEG_TO_RAD), 1e-8);
        const vectorError = length(add(gLab, scale(qLab, -1)));
        if (braggError > acceptance || vectorError > tolerance) continue;

        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = sf ** 2;
        if (baseIntensity < 1e-8) continue;

        const acceptanceWeight = Math.exp(-0.5 * (angularError / Math.max(acceptance / 2.354820045, 0.001)) ** 2);
        const intensity = correctedIntensity(baseIntensity * acceptanceWeight, twoTheta, { lorentzPolarization });
        peaks.push({
          h,
          k,
          l,
          d,
          twoTheta,
          intensity,
          relativeIntensity: intensity,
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

export function simulateSingleCrystalRockingCurve({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  orientation,
  rockingAcceptance,
  lorentzPolarization,
  detectorTwoTheta = 69.1
}) {
  return simulateRockingCurveEnsemble({
    cell,
    atoms,
    wavelength,
    twoThetaMin,
    twoThetaMax,
    maxIndex,
    orientation,
    rockingAcceptance,
    lorentzPolarization,
    detectorTwoTheta,
    ensemble: [{ orientation, weight: 1, component: "single-crystal" }]
  });
}

function simulateRockingCurveEnsemble({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  rockingAcceptance,
  lorentzPolarization,
  detectorTwoTheta = 69.1,
  ensemble = []
}) {
  const normalizedEnsemble = ensemble.filter((sample) => (sample.weight ?? 0) > 1e-12);
  if (normalizedEnsemble.length === 0) {
    return { peaks: [], profile: profileFromSamples(sampleRange(twoThetaMin, twoThetaMax, 720).map((x) => ({ x, y: 0 }))) };
  }

  const qTarget = momentumTransferForScan({
    scan: "rocking-curve",
    twoTheta: detectorTwoTheta,
    omega: 0,
    wavelength
  }).qMagnitude;
  const sigmaDegrees = Math.max((rockingAcceptance ?? 0.35) / 2.354820045, 0.001);
  const sigmaQ = Math.max(qTarget * Math.sin(sigmaDegrees * DEG_TO_RAD), 1e-6);
  const reflectionsBySample = normalizedEnsemble.map((sample) => ({
    ...sample,
    reflections: rockingReflectionsForOrientation({
      cell,
      atoms,
      maxIndex,
      orientation: sample.orientation,
      detectorTwoTheta,
      lorentzPolarization
    })
  }));

  const samples = sampleRange(twoThetaMin, twoThetaMax, 720);
  const profileSamples = [];
  const bestPeaks = new Map();

  for (const omega of samples) {
    const q = momentumTransferForScan({
      scan: "rocking-curve",
      twoTheta: detectorTwoTheta,
      omega,
      wavelength
    });
    const qLab = [q.qx, q.qy, q.qz];
    const qLength = q.qMagnitude;
    if (qLength < 1e-10) {
      profileSamples.push({ x: omega, y: 0 });
      continue;
    }

    const qDirection = scale(qLab, 1 / qLength);
    let totalIntensity = 0;

    for (const sample of reflectionsBySample) {
      for (const reflection of sample.reflections) {
        const vectorError = length(add(reflection.gLab, scale(qLab, -1)));
        const weight = Math.exp(-0.5 * (vectorError / sigmaQ) ** 2);
        if (weight < 1e-6) continue;

        const intensity = reflection.baseIntensity * weight * sample.weight;
        if (intensity < 1e-10) continue;
        totalIntensity += intensity;

        const key = `${reflection.h},${reflection.k},${reflection.l}`;
        const angularError = Math.acos(clamp(dot(reflection.gDirection, qDirection), -1, 1)) / DEG_TO_RAD;
        const existing = bestPeaks.get(key);
        if (!existing || intensity > existing.intensity) {
          bestPeaks.set(key, {
            h: reflection.h,
            k: reflection.k,
            l: reflection.l,
            d: reflection.d,
            twoTheta: omega,
            intensity,
            relativeIntensity: intensity,
            multiplicity: 1,
            angularError,
            detectorAzimuth: detectorTwoTheta,
            detectorTwoTheta,
            component: sample.component,
            crystalliteWeight: sample.weight
          });
        }
      }
    }

    profileSamples.push({ x: omega, y: totalIntensity });
  }

  const peaks = [...bestPeaks.values()].sort((a, b) => a.twoTheta - b.twoTheta || a.angularError - b.angularError);
  const maxIntensity = Math.max(...peaks.map((peak) => peak.intensity), 1);
  for (const peak of peaks) {
    peak.relativeIntensity = 100 * peak.intensity / maxIntensity;
  }

  return {
    peaks,
    profile: profileFromSamples(profileSamples)
  };
}

function rockingReflectionsForOrientation({
  cell,
  atoms,
  maxIndex,
  orientation,
  detectorTwoTheta,
  lorentzPolarization
}) {
  const [ar, br, cr] = reciprocalVectors(cell);
  const reflections = [];

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;
        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLab = rotateVector(gCrystal, orientation);
        const gLength = length(gLab);
        if (gLength < 1e-10) continue;
        const d = 1 / gLength;
        const sf = structureFactorMagnitude(atoms, h, k, l, cell);
        const baseIntensity = correctedIntensity(sf ** 2, detectorTwoTheta, { lorentzPolarization });
        if (baseIntensity < 1e-8) continue;
        reflections.push({
          h,
          k,
          l,
          d,
          gLab,
          gDirection: scale(gLab, 1 / gLength),
          baseIntensity
        });
      }
    }
  }

  return reflections;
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
  rockingAcceptance,
  lorentzPolarization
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
        const intensity = correctedIntensity(baseIntensity * acceptanceWeight, twoTheta, { lorentzPolarization });
        peaks.push({
          h,
          k,
          l,
          d,
          twoTheta,
          intensity,
          relativeIntensity: intensity,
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

export function simulateSingleCrystalInPlanePattern({
  cell,
  atoms,
  wavelength,
  twoThetaMin,
  twoThetaMax,
  maxIndex,
  fwhm,
  orientation,
  rockingAcceptance,
  omega = 0,
  theta = 0,
  lorentzPolarization
}) {
  const peaks = [];
  const [ar, br, cr] = reciprocalVectors(cell);
  const acceptance = rockingAcceptance ?? 0.35;
  const omegaRad = omega * DEG_TO_RAD;
  const thetaRad = theta * DEG_TO_RAD;
  const incident = [Math.cos(omegaRad), 0, -Math.sin(omegaRad)];
  const inPlaneDenominator = 2 * Math.cos(thetaRad) * Math.cos(omegaRad);
  if (Math.abs(inPlaneDenominator) < 1e-10) {
    return { peaks, profile: profileFromPeaks(peaks, twoThetaMin, twoThetaMax, fwhm) };
  }

  for (let h = -maxIndex; h <= maxIndex; h += 1) {
    for (let k = -maxIndex; k <= maxIndex; k += 1) {
      for (let l = -maxIndex; l <= maxIndex; l += 1) {
        if (h === 0 && k === 0 && l === 0) continue;

        const gCrystal = add(add(scale(ar, h), scale(br, k)), scale(cr, l));
        const gLabAtPhiZero = rotateVector(gCrystal, orientation);
        const gLength = length(gLabAtPhiZero);
        const d = 1 / gLength;
        const gInPlaneLength = Math.hypot(gLabAtPhiZero[0], gLabAtPhiZero[1]);
        const targetCosChi = (
          Math.cos(thetaRad) ** 2
          + Math.cos(omegaRad) ** 2
          - (wavelength * gInPlaneLength) ** 2
        ) / inPlaneDenominator;
        if (targetCosChi < -1 || targetCosChi > 1) continue;

        for (const sign of [-1, 1]) {
          const thetaChi = sign * Math.acos(clamp(targetCosChi, -1, 1)) / DEG_TO_RAD;
          const twoThetaChi = 2 * thetaChi;
          if (twoThetaChi < twoThetaMin || twoThetaChi > twoThetaMax) continue;

          const chiRad = thetaChi * DEG_TO_RAD;
          const outgoing = [
            Math.cos(thetaRad) * Math.cos(chiRad),
            Math.cos(thetaRad) * Math.sin(chiRad),
            Math.sin(thetaRad)
          ];
          const q = scale(add(outgoing, scale(incident, -1)), 1 / wavelength);
          const qLength = length(q);
          if (qLength === 0) continue;

          const phi = inPlaneRotationToMatch(gLabAtPhiZero, q);
          const gLab = rotateAroundZ(gLabAtPhiZero, phi);
          const vectorError = length(add(gLab, scale(q, -1)));
          const tolerance = Math.max(qLength * Math.sin(Math.max(acceptance, 0.001) * DEG_TO_RAD), 1e-8);
          if (vectorError > tolerance) continue;

          const angularError = Math.acos(clamp(dot(scale(gLab, 1 / gLength), scale(q, 1 / qLength)), -1, 1)) / DEG_TO_RAD;
          const sf = structureFactorMagnitude(atoms, h, k, l, cell);
          const baseIntensity = sf ** 2;
          if (baseIntensity < 1e-8) continue;

          const scatteringTwoTheta = Math.acos(clamp(dot(incident, outgoing), -1, 1)) / DEG_TO_RAD;
          const acceptanceWeight = Math.exp(-0.5 * (angularError / Math.max(acceptance / 2.354820045, 0.001)) ** 2);
          const intensity = correctedIntensity(baseIntensity * acceptanceWeight, scatteringTwoTheta, { lorentzPolarization });
          peaks.push({
            h,
            k,
            l,
            d,
            twoTheta: twoThetaChi,
            intensity,
            relativeIntensity: intensity,
            multiplicity: 1,
            angularError,
            detectorAzimuth: thetaChi,
            phi,
            scatteringTwoTheta
          });
        }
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
  const step = (max - min) / (points - 1);
  const profile = [];
  let maxY = 0;

  for (let i = 0; i < points; i += 1) {
    const x = min + i * step;
    let y = 0;
    for (const peak of peaks) {
      const sigma = (peak.fwhm ?? fwhm) / 2.354820045;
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

export function profileFromSamples(samples) {
  const maxY = Math.max(...samples.map((sample) => sample.y), 0);
  return samples.map((sample) => ({
    x: sample.x,
    y: maxY > 0 ? 100 * sample.y / maxY : 0
  }));
}

function poleDirection(phiDegrees, psiDegrees) {
  const phi = phiDegrees * DEG_TO_RAD;
  const psi = psiDegrees * DEG_TO_RAD;
  return [
    Math.sin(psi) * Math.cos(phi),
    Math.sin(psi) * Math.sin(phi),
    Math.cos(psi)
  ];
}

function upperHemisphereDirection(direction) {
  return direction[2] < 0 ? scale(direction, -1) : direction;
}

function poleFigureFamilyReflections({
  cell,
  atoms,
  wavelength,
  lorentzPolarization,
  orientation,
  h,
  k,
  l,
  mode
}) {
  const candidates = isApproximatelyCubicCell(cell)
    ? cubicFamilyIndices(h, k, l)
    : [{ h, k, l }];
  const [ar, br, cr] = reciprocalVectors(cell);
  const reflections = [];
  const seenDirections = new Set();

  for (const indices of candidates) {
    const gCrystal = add(add(scale(ar, indices.h), scale(br, indices.k)), scale(cr, indices.l));
    const gLength = length(gCrystal);
    if (gLength <= 1e-10) continue;
    const d = 1 / gLength;
    const braggTwoTheta = twoThetaFromD(d, wavelength);
    const sf = structureFactorMagnitude(atoms, indices.h, indices.k, indices.l, cell);
    const baseIntensity = braggTwoTheta === null ? 0 : correctedIntensity(sf ** 2, braggTwoTheta, { lorentzPolarization });
    const gDirection = scale(gCrystal, 1 / gLength);
    const poleDirection = mode === "single-crystal"
      ? upperHemisphereDirection(scale(rotateVector(gCrystal, orientation), 1 / gLength))
      : upperHemisphereDirection(gDirection);
    const key = poleDirection.map((value) => value.toFixed(6)).join("|");
    if (seenDirections.has(key)) continue;
    seenDirections.add(key);
    reflections.push({
      ...indices,
      d,
      braggTwoTheta,
      baseIntensity,
      gDirection,
      gLab: poleDirection
    });
  }

  reflections.sort((left, right) => canonicalScore(left.h, left.k, left.l) - canonicalScore(right.h, right.k, right.l));
  return reflections;
}

function isApproximatelyCubicCell(cell) {
  const lengths = [cell.a, cell.b, cell.c];
  const mean = lengths.reduce((sum, value) => sum + value, 0) / lengths.length;
  const equalLengths = lengths.every((value) => Math.abs(value - mean) <= Math.max(1e-6, mean * 1e-3));
  const rightAngles = [cell.alpha, cell.beta, cell.gamma].every((value) => Math.abs(value - 90) <= 0.1);
  return equalLengths && rightAngles;
}

function cubicFamilyIndices(h, k, l) {
  const values = [Math.abs(h), Math.abs(k), Math.abs(l)];
  const permutations = uniquePermutations(values);
  const seen = new Set();
  const family = [];
  for (const permutation of permutations) {
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const candidate = {
            h: permutation[0] * sx,
            k: permutation[1] * sy,
            l: permutation[2] * sz
          };
          const key = `${candidate.h},${candidate.k},${candidate.l}`;
          if (seen.has(key)) continue;
          seen.add(key);
          family.push(candidate);
        }
      }
    }
  }
  return family;
}

function uniquePermutations(values) {
  const results = [];
  const seen = new Set();
  const permute = (prefix, remaining) => {
    if (remaining.length === 0) {
      const key = prefix.join(",");
      if (!seen.has(key)) {
        seen.add(key);
        results.push(prefix);
      }
      return;
    }
    for (let index = 0; index < remaining.length; index += 1) {
      permute([...prefix, remaining[index]], remaining.filter((_, remainingIndex) => remainingIndex !== index));
    }
  };
  permute([], values);
  return results;
}

function sampleRange(min, max, sampleCount) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (Math.abs(max - min) < 1e-9) return [min];
  const samples = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const fraction = index / Math.max(sampleCount - 1, 1);
    samples.push(min + (max - min) * fraction);
  }
  return samples;
}

export function lorentzPolarizationFactor(twoTheta) {
  const theta = (twoTheta * DEG_TO_RAD) / 2;
  const sinTheta = Math.sin(theta);
  const cosTheta = Math.cos(theta);
  if (Math.abs(sinTheta) < 1e-8 || Math.abs(cosTheta) < 1e-8) return 0;
  return (1 + Math.cos(2 * theta) ** 2) / (sinTheta ** 2 * cosTheta);
}

export function textureScatteringDirection(twoTheta, geometry = "theta-2theta") {
  const scan = normalizedScan(typeof geometry === "string" ? { scan: geometry } : geometry);
  if (scan === "omega-2theta") {
    return omegaTwoThetaScatteringDirection(twoTheta, typeof geometry === "string" ? 0 : geometry.omega ?? 0);
  }
  if (scan === "rocking-curve") {
    const detectorTwoTheta = typeof geometry === "string" ? twoTheta : geometry.detectorTwoTheta ?? twoTheta;
    return omegaTwoThetaScatteringDirection(detectorTwoTheta, typeof geometry === "string" ? 0 : geometry.omega ?? 0);
  }
  if (scan === "phi-2theta-chi") {
    const q = momentumTransferForScan({
      scan,
      twoTheta,
      wavelength: 1,
      omega: typeof geometry === "string" ? 0 : geometry.omega ?? 0,
      theta: typeof geometry === "string" ? 0 : geometry.theta ?? 0
    });
    const qVector = [q.qx, q.qy, q.qz];
    return q.qMagnitude > 0 ? scale(qVector, 1 / q.qMagnitude) : [0, 0, 1];
  }
  return [0, 0, 1];
}

function correctedIntensity(intensity, twoTheta, { lorentzPolarization } = {}) {
  return lorentzPolarization ? intensity * lorentzPolarizationFactor(twoTheta) : intensity;
}

function normalizedMode(mode) {
  if (mode === "single-crystal-theta-2theta") return "single-crystal";
  return mode;
}

function normalizedScan(options) {
  const scan = options.scan ?? options.textureGeometry;
  if (scan === "fixed-incident") return "omega-2theta";
  if (scan) return scan;
  if (options.mode === "single-crystal") return "omega-2theta";
  return "theta-2theta";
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

function tokenizeCif(text) {
  const tokens = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    let line = lines[lineIndex];
    if (line.startsWith(";")) {
      const block = [];
      lineIndex += 1;
      while (lineIndex < lines.length && !lines[lineIndex].startsWith(";")) {
        block.push(lines[lineIndex]);
        lineIndex += 1;
      }
      tokens.push(block.join("\n"));
      continue;
    }

    let current = "";
    let quote = null;
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (!quote && char === "#") break;
      if (quote) {
        if (char === quote && (index === line.length - 1 || /\s/.test(line[index + 1]))) {
          tokens.push(current);
          current = "";
          quote = null;
        } else {
          current += char;
        }
        continue;
      }
      if (char === "'" || char === "\"") {
        if (current) {
          tokens.push(current);
          current = "";
        }
        quote = char;
      } else if (/\s/.test(char)) {
        if (current) {
          tokens.push(current);
          current = "";
        }
      } else {
        current += char;
      }
    }
    if (current) tokens.push(current);
  }
  return tokens.filter((token) => token !== "");
}

function requiredCifTag(tags, tag) {
  const value = tags.get(tag.toLowerCase());
  if (value === undefined) throw new Error(`CIF is missing required tag ${tag}`);
  return value;
}

function cifNumber(value) {
  if (value === undefined || value === null) return NaN;
  const cleaned = stripCifQuotes(String(value)).replace(/\([^)]*\)$/, "");
  return Number(cleaned);
}

function stripCifQuotes(value) {
  return value.trim().replace(/^['"]|['"]$/g, "");
}

function supportedSpaceGroupFromCif(value, fallback = true) {
  const normalized = stripCifQuotes(String(value))
    .replace(/\s+/g, "")
    .replace(/_/g, "")
    .replace(/−/g, "-")
    .toLowerCase();
  const byNumber = {
    "1": "P1",
    "221": "Pm-3m",
    "225": "Fm-3m",
    "227": "Fd-3m"
  };
  const bySymbol = {
    p1: "P1",
    "pm-3m": "Pm-3m",
    pm3m: "Pm-3m",
    "fm-3m": "Fm-3m",
    fm3m: "Fm-3m",
    "fd-3m": "Fd-3m",
    fd3m: "Fd-3m"
  };
  return byNumber[normalized] ?? bySymbol[normalized] ?? (fallback ? "P1" : null);
}

function elementFromCifAtom(value, rowNumber) {
  const raw = stripCifQuotes(String(value));
  const match = raw.match(/[A-Za-z]{1,2}/);
  if (!match) throw new Error(`CIF atom row ${rowNumber} has no recognizable element`);
  const element = normalizeElementSymbol(match[0]);
  if (!FORM_FACTOR_TABLE[element]) {
    throw new Error(`Unknown or unsupported element "${raw}" in CIF atom row ${rowNumber}`);
  }
  return element;
}

function roundForInput(value) {
  return Number(value.toFixed(8)).toString();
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

function symmetryOperations(spaceGroup, customSymmetryOperations = null) {
  if (Array.isArray(customSymmetryOperations) && customSymmetryOperations.length > 0) {
    return customSymmetryOperations;
  }
  if (spaceGroup === "P1") return [{ matrix: identityMatrix(), translation: [0, 0, 0] }];
  if (spaceGroup === "Pm-3m") return combineOperations(cubicPointOperations(), [[0, 0, 0]]);
  if (spaceGroup === "Fm-3m") return combineOperations(cubicPointOperations(), faceCenteredTranslations());
  if (spaceGroup === "Fd-3m") return combineOperations(cubicPointOperations(), diamondTranslations());
  throw new Error(`Unsupported space group "${spaceGroup}"`);
}

function symmetryOperationsFromCifLoops(loops) {
  const loop = loops.find((candidate) => {
    const normalizedHeaders = candidate.headers.map((header) => header.toLowerCase());
    return normalizedHeaders.includes("_space_group_symop_operation_xyz")
      || normalizedHeaders.includes("_symmetry_equiv_pos_as_xyz");
  });
  if (!loop) return [];

  const headerIndex = new Map(loop.headers.map((header, index) => [header.toLowerCase(), index]));
  const operationColumn = headerIndex.get("_space_group_symop_operation_xyz")
    ?? headerIndex.get("_symmetry_equiv_pos_as_xyz");
  if (operationColumn === undefined) return [];

  return loop.rows
    .map((row, rowIndex) => parseCifSymmetryOperation(row[operationColumn], rowIndex + 1))
    .filter(Boolean);
}

function parseCifSymmetryOperation(rawOperation, rowNumber) {
  const components = stripCifQuotes(String(rawOperation)).split(",").map((component) => component.trim());
  if (components.length !== 3) {
    throw new Error(`CIF symmetry row ${rowNumber} is invalid: "${rawOperation}"`);
  }
  const [xExpr, yExpr, zExpr] = components.map((component) => parseCifSymmetryExpression(component, rowNumber));
  return {
    matrix: [xExpr.coefficients, yExpr.coefficients, zExpr.coefficients],
    translation: [xExpr.translation, yExpr.translation, zExpr.translation]
  };
}

function parseCifSymmetryExpression(expression, rowNumber) {
  const cleaned = expression.replace(/\s+/g, "");
  const terms = cleaned.match(/[+-]?[^+-]+/g);
  if (!terms || terms.length === 0) {
    throw new Error(`CIF symmetry row ${rowNumber} contains an empty coordinate expression`);
  }

  const coefficients = [0, 0, 0];
  let translation = 0;
  for (const term of terms) {
    const variable = term.match(/[xyz]/i);
    if (variable) {
      const axis = variable[0].toLowerCase();
      const index = axis === "x" ? 0 : axis === "y" ? 1 : 2;
      coefficients[index] += term.trim().startsWith("-") ? -1 : 1;
      continue;
    }
    translation += parseCifFraction(term, rowNumber);
  }

  return {
    coefficients,
    translation: wrapFraction(translation)
  };
}

function parseCifFraction(value, rowNumber) {
  const cleaned = value.trim();
  const sign = cleaned.startsWith("-") ? -1 : 1;
  const unsigned = cleaned.startsWith("+") || cleaned.startsWith("-") ? cleaned.slice(1) : cleaned;
  if (!unsigned) {
    throw new Error(`CIF symmetry row ${rowNumber} contains an invalid translation term "${value}"`);
  }
  if (unsigned.includes("/")) {
    const [numeratorText, denominatorText] = unsigned.split("/");
    const numerator = Number(numeratorText);
    const denominator = Number(denominatorText);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
      throw new Error(`CIF symmetry row ${rowNumber} contains an invalid fraction "${value}"`);
    }
    return sign * (numerator / denominator);
  }
  const parsed = Number(unsigned);
  if (!Number.isFinite(parsed)) {
    throw new Error(`CIF symmetry row ${rowNumber} contains an invalid translation term "${value}"`);
  }
  return sign * parsed;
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
  if (orientation.matrix) return multiplyMatrixVector(orientation.matrix, point);

  const roll = (orientation.roll ?? 0) * DEG_TO_RAD;
  const pitch = (orientation.pitch ?? 0) * DEG_TO_RAD;
  const yaw = (orientation.yaw ?? 0) * DEG_TO_RAD;
  let [x, y, z] = point;

  [y, z] = [y * Math.cos(roll) - z * Math.sin(roll), y * Math.sin(roll) + z * Math.cos(roll)];
  [x, z] = [x * Math.cos(pitch) + z * Math.sin(pitch), -x * Math.sin(pitch) + z * Math.cos(pitch)];
  [x, y] = [x * Math.cos(yaw) - y * Math.sin(yaw), x * Math.sin(yaw) + y * Math.cos(yaw)];
  return [x, y, z];
}

function rotateAroundZ(point, angleDegrees) {
  const angle = angleDegrees * DEG_TO_RAD;
  const [x, y, z] = point;
  return [
    x * Math.cos(angle) - y * Math.sin(angle),
    x * Math.sin(angle) + y * Math.cos(angle),
    z
  ];
}

function inPlaneRotationToMatch(vector, target) {
  const vectorAngle = Math.atan2(vector[1], vector[0]);
  const targetAngle = Math.atan2(target[1], target[0]);
  return wrapDegrees((targetAngle - vectorAngle) / DEG_TO_RAD);
}

function wrapDegrees(angle) {
  return ((angle + 180) % 360 + 360) % 360 - 180;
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
