import test from "node:test";
import assert from "node:assert/strict";
import {
  atomicScatteringFactor,
  atomicFormFactor,
  dSpacing,
  energyKeVFromWavelength,
  expandAtoms,
  parseAtoms,
  prepareStructure,
  simulatePowderPattern,
  simulateSingleCrystalPattern,
  simulateSingleCrystalThetaTwoThetaPattern,
  twoThetaFromD
} from "../src/xrd.js";

test("cubic d-spacing follows a / sqrt(h^2 + k^2 + l^2)", () => {
  const cell = { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 };
  assert.equal(round(dSpacing(cell, 1, 0, 0)), 4);
  assert.equal(round(dSpacing(cell, 1, 1, 0)), round(4 / Math.sqrt(2)));
  assert.equal(round(dSpacing(cell, 1, 1, 1)), round(4 / Math.sqrt(3)));
});

test("Bragg conversion returns expected 2theta for silicon 111 with Cu K alpha", () => {
  const d111 = 5.431 / Math.sqrt(3);
  const twoTheta = twoThetaFromD(d111, 1.5406);
  assert.equal(round(twoTheta, 3), 28.442);
});

test("atom parsing normalizes element symbols and rejects unsupported elements", () => {
  assert.equal(parseAtoms("si 0 0 0")[0].element, "Si");
  assert.equal(parseAtoms("Fe3+ 0 0 0")[0].charge, 3);
  assert.equal(parseAtoms("O2- 0 0 0")[0].charge, -2);
  assert.throws(() => parseAtoms("Xx 0 0 0"), /Unknown or unsupported element "Xx" on atom line 1/);
});

test("beam energy is derived from wavelength", () => {
  assert.equal(round(energyKeVFromWavelength(1.5406), 3), 8.048);
});

test("atomic form factor decreases with scattering angle", () => {
  assert.ok(atomicFormFactor("Si", 0) > atomicFormFactor("Si", 0.35));
});

test("thermal and anomalous atom options affect scattering factors", () => {
  const cold = parseAtoms("Si 0 0 0")[0];
  const warm = parseAtoms("Si 0 0 0 B=1.5")[0];
  const anomalous = parseAtoms("Si 0 0 0 fp=-0.2 fpp=0.1")[0];
  assert.ok(atomicScatteringFactor(warm, 0.35).real < atomicScatteringFactor(cold, 0.35).real);
  assert.equal(round(atomicScatteringFactor(anomalous, 0).real, 4), round(atomicFormFactor("Si", 0) - 0.2, 4));
  assert.equal(atomicScatteringFactor(anomalous, 0).imaginary, 0.1);
});

test("space-group expansion deduplicates equivalent fractional positions", () => {
  assert.equal(expandAtoms(parseAtoms("Si 0 0 0"), { structureMode: "asymmetric-unit", spaceGroup: "P1" }).length, 1);
  assert.equal(expandAtoms(parseAtoms("Si 0 0 0"), { structureMode: "asymmetric-unit", spaceGroup: "Fm-3m" }).length, 4);
  const diamondSi = expandAtoms(parseAtoms("Si 0 0 0"), { structureMode: "asymmetric-unit", spaceGroup: "Fd-3m" });
  assert.equal(diamondSi.length, 8);
  assert.equal(diamondSi.some((atom) => round(atom.x, 2) === 0.25 && round(atom.y, 2) === 0.25 && round(atom.z, 2) === 0.25), true);
});

test("structure preparation reports generated and merged atom counts", () => {
  const structure = prepareStructure(parseAtoms("Si 0 0 0"), { structureMode: "asymmetric-unit", spaceGroup: "Fd-3m" });
  assert.equal(structure.inputAtomCount, 1);
  assert.equal(structure.atoms.length, 8);
  assert.equal(structure.generatedAtomCount, 384);
  assert.equal(structure.duplicateAtomCount, 376);
});

test("Pm-3m expansion generates the three cubic oxygen positions from one asymmetric oxygen", () => {
  const oxygens = expandAtoms(parseAtoms("O 0.5 0.5 0"), { structureMode: "asymmetric-unit", spaceGroup: "Pm-3m" });
  assert.equal(oxygens.length, 3);
  assert.equal(oxygens.some((atom) => atom.x === 0.5 && atom.y === 0.5 && atom.z === 0), true);
  assert.equal(oxygens.some((atom) => atom.x === 0.5 && atom.y === 0 && atom.z === 0.5), true);
  assert.equal(oxygens.some((atom) => atom.x === 0 && atom.y === 0.5 && atom.z === 0.5), true);
});

test("silicon powder pattern includes the first strong 111 peak", () => {
  const atoms = parseAtoms(`Si 0 0 0
Si 0.25 0.25 0.25
Si 0.5 0.5 0
Si 0.75 0.75 0.25
Si 0.5 0 0.5
Si 0.75 0.25 0.75
Si 0 0.5 0.5
Si 0.25 0.75 0.75`);
  const result = simulatePowderPattern({
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms,
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18
  });
  const firstPeak = result.peaks[0];
  assert.deepEqual([Math.abs(firstPeak.h), Math.abs(firstPeak.k), Math.abs(firstPeak.l)].sort(), [1, 1, 1]);
  assert.equal(round(firstPeak.twoTheta, 2), 28.44);
});

test("single-crystal mode filters reflections by orientation", () => {
  const result = simulateSingleCrystalPattern({
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: 1,
    twoThetaMax: 80,
    maxIndex: 2,
    fwhm: 0.18,
    rockingAcceptance: 0.5,
    orientation: {
      roll: 0,
      pitch: Math.acos(-0.125) * 180 / Math.PI,
      yaw: 0
    }
  });

  assert.equal(result.peaks.some((peak) => peak.h === 1 && peak.k === 0 && peak.l === 0), true);
  assert.equal(result.peaks.every((peak) => peak.angularError <= 0.5), true);
});

test("single-crystal theta-2theta mode finds Si 004 when c is aligned with lab z", () => {
  const result = simulateSingleCrystalThetaTwoThetaPattern({
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 0.35,
    orientation: { roll: 0, pitch: 0, yaw: 0 }
  });

  assert.equal(result.peaks.some((peak) => peak.h === 0 && peak.k === 0 && peak.l === 4), true);
  assert.equal(result.peaks.some((peak) => peak.h === 0 && peak.k === 0 && Math.abs(peak.l) === 2), false);
  const si004 = result.peaks.find((peak) => peak.h === 0 && peak.k === 0 && peak.l === 4);
  assert.equal(round(si004.twoTheta, 2), 69.13);
});

test("Fd-3m asymmetric Si input expands before single-crystal theta-2theta simulation", () => {
  const result = simulateSingleCrystalThetaTwoThetaPattern({
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: expandAtoms(parseAtoms("Si 0 0 0"), { structureMode: "asymmetric-unit", spaceGroup: "Fd-3m" }),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 0.35,
    orientation: { roll: 0, pitch: 0, yaw: 0 }
  });

  assert.equal(result.peaks.some((peak) => peak.h === 0 && peak.k === 0 && peak.l === 4), true);
});

function siliconAtoms() {
  return parseAtoms(`Si 0 0 0
Si 0.25 0.25 0.25
Si 0.5 0.5 0
Si 0.75 0.75 0.25
Si 0.5 0 0.5
Si 0.75 0.25 0.75
Si 0 0.5 0.5
Si 0.25 0.75 0.75`);
}

function round(value, digits = 6) {
  return Number(value.toFixed(digits));
}
