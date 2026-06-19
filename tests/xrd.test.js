import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  atomicScatteringFactor,
  atomicFormFactor,
  dSpacing,
  energyKeVFromWavelength,
  expandAtoms,
  crystalliteOrientationSamples,
  lorentzPolarizationFactor,
  momentumTransferForScan,
  parseAtoms,
  parseCif,
  prepareStructure,
  simulateReciprocalMap,
  SUPPORTED_SPACE_GROUPS,
  simulateXrd,
  simulatePowderPattern,
  simulateSingleCrystalPattern,
  textureScatteringDirection,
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
  assert.equal(parseAtoms("U 0 0 0")[0].element, "U");
  assert.equal(parseAtoms("Fe3+ 0 0 0")[0].charge, 3);
  assert.equal(parseAtoms("O2- 0 0 0")[0].charge, -2);
  assert.throws(() => parseAtoms("Xx 0 0 0"), /Unknown or unsupported element "Xx" on atom line 1/);
  assert.throws(() => parseAtoms("Np 0 0 0"), /Unknown or unsupported element "Np" on atom line 1/);
});

test("CIF parsing imports cell, space group, atom sites, and B factors", () => {
  const imported = parseCif(`
data_si
_cell_length_a 5.431(2)
_cell_length_b 5.431
_cell_length_c 5.431
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_name_H-M_alt 'F d -3 m'
loop_
  _atom_site_label
  _atom_site_type_symbol
  _atom_site_fract_x
  _atom_site_fract_y
  _atom_site_fract_z
  _atom_site_B_iso_or_equiv
  Si1 Si 0 0 0 0.42
`);

  assert.deepEqual(imported.cell, { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 });
  assert.equal(imported.spaceGroup, "Fd-3m");
  assert.equal(imported.structureMode, "asymmetric-unit");
  assert.equal(imported.atomsText, "Si 0 0 0 B=0.42");
});

test("CIF parsing preserves multiple atom rows that use placeholder values", () => {
  const imported = parseCif(readFileSync(new URL("../FeRh.cif", import.meta.url), "utf8"));

  assert.equal(imported.atomsText, "Fe 0 0 0\nRh 0.5 0.5 0.5");
});

test("CIF parsing tolerates incomplete non-atom loops before cell tags", () => {
  const imported = parseCif(readFileSync(new URL("../YIG.cif", import.meta.url), "utf8"));

  assert.deepEqual(imported.cell, { a: 12.376, b: 12.376, c: 12.376, alpha: 90, beta: 90, gamma: 90 });
  assert.equal(imported.structureMode, "asymmetric-unit");
  assert.equal(imported.symmetryOperations.length, 96);
  assert.equal(imported.atomsText.split("\n").length, 4);
});

test("CIF-provided symmetry operations expand YIG asymmetric sites to 160 atoms", () => {
  const imported = parseCif(readFileSync(new URL("../YIG.cif", import.meta.url), "utf8"));
  const atoms = parseAtoms(imported.atomsText);
  const prepared = prepareStructure(atoms, {
    structureMode: imported.structureMode,
    spaceGroup: imported.spaceGroup,
    symmetryOperations: imported.symmetryOperations
  });

  assert.equal(prepared.inputAtomCount, 4);
  assert.equal(prepared.atoms.length, 160);
});

test("CIF parsing warns when the space group is unsupported", () => {
  const imported = parseCif(`
data_unknown
_cell_length_a 4
_cell_length_b 5
_cell_length_c 6
_cell_angle_alpha 90
_cell_angle_beta 100
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'Pnma'
loop_
  _atom_site_label
  _atom_site_fract_x
  _atom_site_fract_y
  _atom_site_fract_z
  C1 0.1 0.2 0.3
`);

  assert.equal(imported.spaceGroup, "P1");
  assert.equal(imported.structureMode, "full-basis");
  assert.equal(imported.warnings.length, 1);
  assert.equal(imported.atomsText, "C 0.1 0.2 0.3");
});

test("supported space groups include common monoclinic, tetragonal, and cubic groups", () => {
  const names = new Set(SUPPORTED_SPACE_GROUPS.map((group) => group.name));
  assert.equal(names.has("P21/c"), true);
  assert.equal(names.has("I4/mmm"), true);
  assert.equal(names.has("Im-3m"), true);
});

test("space-group aliases and numbers from CIF names normalize to supported groups", () => {
  const p21c = parseCif(`
data_test
_cell_length_a 5
_cell_length_b 6
_cell_length_c 7
_cell_angle_alpha 90
_cell_angle_beta 100
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'P 1 21/c 1'
loop_
  _atom_site_label
  _atom_site_fract_x
  _atom_site_fract_y
  _atom_site_fract_z
  O1 0.1 0.2 0.3
`);
  const i4mmm = parseCif(`
data_test
_cell_length_a 4
_cell_length_b 4
_cell_length_c 8
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_space_group_IT_number 139
loop_
  _atom_site_label
  _atom_site_fract_x
  _atom_site_fract_y
  _atom_site_fract_z
  Ti1 0 0 0
`);

  assert.equal(p21c.spaceGroup, "P21/c");
  assert.equal(i4mmm.spaceGroup, "I4/mmm");
});

test("P-1, P21/c, and I4/mmm expand asymmetric atoms through the new space-group table", () => {
  assert.equal(expandAtoms(parseAtoms("C 0.1 0.2 0.3"), { structureMode: "asymmetric-unit", spaceGroup: "P-1" }).length, 2);
  assert.equal(expandAtoms(parseAtoms("O 0.1 0.2 0.3"), { structureMode: "asymmetric-unit", spaceGroup: "P21/c" }).length, 4);
  assert.equal(expandAtoms(parseAtoms("Ti 0 0 0"), { structureMode: "asymmetric-unit", spaceGroup: "I4/mmm" }).length, 2);
});

test("beam energy is derived from wavelength", () => {
  assert.equal(round(energyKeVFromWavelength(1.5406), 3), 8.048);
});

test("theta-2theta momentum transfer follows lab z", () => {
  const q = momentumTransferForScan({
    scan: "theta-2theta",
    twoTheta: 60,
    wavelength: 1
  });

  assert.equal(round(q.qx, 6), 0);
  assert.equal(round(q.qy, 6), 0);
  assert.equal(round(q.qz, 6), 1);
});

test("phi-2theta_chi momentum transfer uses omega, theta, and half detector azimuth", () => {
  const q = momentumTransferForScan({
    scan: "phi-2theta-chi",
    twoTheta: 60,
    wavelength: 1,
    omega: 0,
    theta: 0
  });

  assert.equal(round(q.qx, 6), round(Math.cos(Math.PI / 6) - 1, 6));
  assert.equal(round(q.qy, 6), 0.5);
  assert.equal(round(q.qz, 6), 0);
});

test("rocking-curve momentum transfer uses scanned omega with fixed detector 2theta", () => {
  const q = momentumTransferForScan({
    scan: "rocking-curve",
    twoTheta: 60,
    wavelength: 1,
    omega: 30
  });

  assert.equal(round(q.qx, 6), 0);
  assert.equal(round(q.qy, 6), 0);
  assert.equal(round(q.qz, 6), 1);
});

test("reciprocal-space map returns reciprocal-lattice reflections with normalized intensity", () => {
  const map = simulateReciprocalMap({
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    maxIndex: 1
  });

  assert.ok(map.points.length > 0);
  const h100 = map.points.find((point) => point.h === 1 && point.k === 0 && point.l === 0);
  assert.ok(h100);
  assert.equal(round(h100.qMagnitude, 6), round(1 / 4, 6));
  assert.equal(Math.max(...map.points.map((point) => point.relativeIntensity)), 100);
});

test("reciprocal-space map can be rotated into the lab frame", () => {
  const map = simulateReciprocalMap({
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    maxIndex: 1,
    orientation: { roll: 0, pitch: 0, yaw: 90 }
  });

  const h100 = map.points.find((point) => point.h === 1 && point.k === 0 && point.l === 0);
  assert.ok(h100);
  assert.equal(round(h100.qx, 6), 0);
  assert.equal(round(h100.qy, 6), round(1 / 4, 6));
});

test("atomic form factor decreases with scattering angle", () => {
  assert.ok(atomicFormFactor("Si", 0) > atomicFormFactor("Si", 0.35));
  assert.ok(atomicFormFactor("Au", 0) > 78);
});

test("Lorentz-polarization correction can be applied to powder intensities", () => {
  const commonOptions = {
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18
  };
  const uncorrected = simulatePowderPattern({ ...commonOptions, lorentzPolarization: false });
  const corrected = simulatePowderPattern({ ...commonOptions, lorentzPolarization: true });

  assert.ok(lorentzPolarizationFactor(30) > 0);
  assert.deepEqual(
    corrected.peaks.map((peak) => round(peak.twoTheta, 4)),
    uncorrected.peaks.map((peak) => round(peak.twoTheta, 4))
  );
  assert.notEqual(round(corrected.peaks[0].intensity, 3), round(uncorrected.peaks[0].intensity, 3));
});

test("single-crystal rocking curve finds the Si 004 reflection near the expected omega", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "rocking-curve",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 30,
    twoThetaMax: 40,
    detectorTwoTheta: 69.13,
    maxIndex: 8,
    rockingAcceptance: 0.4,
    orientation: { roll: 0, pitch: 0, yaw: 0 },
    lorentzPolarization: false
  });

  const peak = result.peaks.find((item) => item.h === 0 && item.k === 0 && Math.abs(item.l) === 4);
  assert.ok(peak, "Expected to find a 004-family rocking-curve peak");
  assert.ok(Math.abs(peak.twoTheta - 34.565) < 0.5, `Expected omega near 34.565 deg, got ${peak?.twoTheta}`);
  assert.ok(Math.max(...result.profile.map((point) => point.y)) > 90);
});

test("textured rocking curve is consistent with a textured theta-2theta peak at the same Bragg angle", () => {
  const options = {
    mode: "textured-powder",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    maxIndex: 8,
    fwhm: 0.18,
    lorentzPolarization: false,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 12 }
  };

  const thetaTwoTheta = simulateXrd({
    ...options,
    scan: "theta-2theta",
    twoThetaMin: 69.0,
    twoThetaMax: 69.2
  });
  const matchingPeak = thetaTwoTheta.peaks.find((peak) => Math.abs(peak.h) === 0 && Math.abs(peak.k) === 0 && Math.abs(peak.l) === 4);
  assert.ok(matchingPeak, "Expected a textured theta-2theta 004 peak");

  const rocking = simulateXrd({
    ...options,
    scan: "rocking-curve",
    detectorTwoTheta: matchingPeak.twoTheta,
    twoThetaMin: matchingPeak.twoTheta / 2 - 2,
    twoThetaMax: matchingPeak.twoTheta / 2 + 2,
    rockingAcceptance: 0.35
  });

  assert.ok(Math.max(...rocking.profile.map((point) => point.y)) > 1, "Expected nonzero rocking-curve intensity at the matched Bragg condition");
});

test("textured rocking curve preserves off-axis textured theta-2theta peaks", () => {
  const cell = { a: 12.376, b: 12.376, c: 12.376, alpha: 90, beta: 90, gamma: 90 };
  const thetaTwoTheta = simulateXrd({
    mode: "textured-powder",
    scan: "theta-2theta",
    cell,
    atoms: parseAtoms("Y 0.125 0 0.25\nFe 0 0 0\nFe 0.5 0.5 0.5\nO 0.0349 0.0497 0.1518"),
    wavelength: 1.5406,
    twoThetaMin: 20,
    twoThetaMax: 21,
    maxIndex: 8,
    fwhm: 0.18,
    lorentzPolarization: false,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 12 }
  });

  const peak022 = thetaTwoTheta.peaks.find((peak) => peak.h === 0 && Math.abs(peak.k) === 2 && Math.abs(peak.l) === 2);
  assert.ok(peak022, "Expected a textured theta-2theta 022-family peak");

  const rocking = simulateXrd({
    mode: "textured-powder",
    scan: "rocking-curve",
    cell,
    atoms: parseAtoms("Y 0.125 0 0.25\nFe 0 0 0\nFe 0.5 0.5 0.5\nO 0.0349 0.0497 0.1518"),
    wavelength: 1.5406,
    detectorTwoTheta: peak022.twoTheta,
    twoThetaMin: peak022.twoTheta / 2 - 2,
    twoThetaMax: peak022.twoTheta / 2 + 2,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 0.35,
    lorentzPolarization: false,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 12 }
  });

  assert.ok(Math.max(...rocking.profile.map((point) => point.y)) > 1, "Expected nonzero rocking intensity for the off-axis 022 peak");
});

test("zero mosaic spread retains the perfectly aligned textured rocking-curve peak", () => {
  const result = simulateXrd({
    mode: "textured-powder",
    scan: "rocking-curve",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    detectorTwoTheta: 69.13,
    twoThetaMin: 33,
    twoThetaMax: 36,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 0.35,
    lorentzPolarization: false,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 0 }
  });

  assert.ok(Math.max(...result.profile.map((point) => point.y)) > 1, "Expected a nonzero rocking-curve peak at zero mosaic spread");
  assert.ok(result.peaks.some((peak) => peak.h === 0 && peak.k === 0 && Math.abs(peak.l) === 4));
});

test("textured powder uses a deterministic many-crystallites orientation ensemble", () => {
  const cell = { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 };
  const orientation = { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 6 };
  const samples = crystalliteOrientationSamples(orientation);
  assert.equal(samples.length, 49);
  assert.equal(samples.every((sample) => sample.orientation.pitch === 0), true);
  assert.equal(samples.every((sample) => Array.isArray(sample.orientation.matrix)), true);
  assert.ok(samples.some((sample) => round(matrixMisorientationAngle(sample.orientation.matrix), 1) === 6));
  assert.ok(samples.some((sample) => round(matrixMisorientationAngle(sample.orientation.matrix), 1) === 12));
  assert.deepEqual(textureScatteringDirection(69, "theta-2theta"), [0, 0, 1]);
  assert.ok(textureScatteringDirection(69, "omega-2theta")[0] < 0);
  assert.notDeepEqual(
    textureScatteringDirection(69, { scan: "omega-2theta", omega: 15 }).map((value) => round(value, 4)),
    textureScatteringDirection(69, { scan: "omega-2theta", omega: 0 }).map((value) => round(value, 4))
  );

  const powder = simulateXrd({
    mode: "powder",
    scan: "theta-2theta",
    cell,
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    lorentzPolarization: false,
    orientation
  });
  const textured = simulateXrd({
    mode: "textured-powder",
    cell,
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    lorentzPolarization: false,
    orientation,
    scan: "theta-2theta"
  });
  const fixedIncident = simulateXrd({
    mode: "textured-powder",
    cell,
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 12,
    lorentzPolarization: false,
    orientation,
    scan: "omega-2theta"
  });
  const powder004 = powder.peaks.find((peak) => Math.abs(peak.h) === 0 && Math.abs(peak.k) === 0 && Math.abs(peak.l) === 4);
  const textured004 = textured.peaks.find((peak) => Math.abs(peak.h) === 0 && Math.abs(peak.k) === 0 && Math.abs(peak.l) === 4);

  assert.ok(textured004.relativeIntensity > powder004.relativeIntensity);
  assert.ok(fixedIncident.peaks.length > 0);
  assert.equal(fixedIncident.peaks.every((peak) => peak.component === "texture-weighted"), true);
});

test("textured in-plane scan changes as the mosaic spread broadens", () => {
  const sharp = simulateXrd({
    mode: "textured-powder",
    scan: "phi-2theta-chi",
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: 20,
    twoThetaMax: 40,
    maxIndex: 1,
    fwhm: 0.18,
    lorentzPolarization: false,
    omega: 0,
    theta: 0,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 1 }
  });
  const broad = simulateXrd({
    mode: "textured-powder",
    scan: "phi-2theta-chi",
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: 20,
    twoThetaMax: 40,
    maxIndex: 1,
    fwhm: 0.18,
    lorentzPolarization: false,
    omega: 0,
    theta: 0,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 12 }
  });

  assert.notDeepEqual(
    broad.peaks.map((peak) => round(peak.relativeIntensity, 3)),
    sharp.peaks.map((peak) => round(peak.relativeIntensity, 3))
  );
});

test("textured theta-2theta converges to powder at full mosaic spread", () => {
  const common = {
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    lorentzPolarization: false,
    scan: "theta-2theta"
  };
  const powder = simulateXrd({
    ...common,
    mode: "powder",
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 0, textureSpread: 180 }
  });
  const broadTexture = simulateXrd({
    ...common,
    mode: "textured-powder",
    orientation: { roll: 37, pitch: -23, yaw: 91, texture: 1, textureSpread: 180 }
  });

  assert.deepEqual(
    broadTexture.peaks.map((peak) => [round(peak.twoTheta, 4), round(peak.relativeIntensity, 4)]),
    powder.peaks.map((peak) => [round(peak.twoTheta, 4), round(peak.relativeIntensity, 4)])
  );
});

test("powder scan modes match textured powder with zero texture strength", () => {
  const common = {
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: -60,
    twoThetaMax: 80,
    maxIndex: 2,
    fwhm: 0.18,
    lorentzPolarization: false
  };
  for (const scan of ["theta-2theta", "omega-2theta", "phi-2theta-chi"]) {
    const scanOptions = scan === "phi-2theta-chi" ? { omega: 0, theta: 0 } : {};
    const powder = simulateXrd({
      ...common,
      ...scanOptions,
      mode: "powder",
      scan,
      orientation: { roll: 0, pitch: 0, yaw: 0, texture: 0, textureSpread: 180 }
    });
    const zeroTexture = simulateXrd({
      ...common,
      ...scanOptions,
      mode: "textured-powder",
      scan,
      orientation: { roll: 33, pitch: -21, yaw: 74, texture: 0, textureSpread: 1 }
    });

    assert.deepEqual(
      zeroTexture.peaks.map((peak) => [round(peak.twoTheta, 4), round(peak.relativeIntensity, 4)]),
      powder.peaks.map((peak) => [round(peak.twoTheta, 4), round(peak.relativeIntensity, 4)])
    );
  }
});

test("textured omega-2theta and in-plane scans converge to uniform ODF at full mosaic spread", () => {
  const common = {
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: -60,
    twoThetaMax: 80,
    maxIndex: 2,
    fwhm: 0.18,
    lorentzPolarization: false
  };
  for (const scan of ["omega-2theta", "phi-2theta-chi"]) {
    const scanOptions = scan === "phi-2theta-chi" ? { omega: 0, theta: 0 } : {};
    const powder = simulateXrd({
      ...common,
      ...scanOptions,
      mode: "powder",
      scan,
      orientation: { roll: 0, pitch: 0, yaw: 0, texture: 0, textureSpread: 180 }
    });
    const broadTexture = simulateXrd({
      ...common,
      ...scanOptions,
      mode: "textured-powder",
      scan,
      orientation: { roll: 33, pitch: -21, yaw: 74, texture: 1, textureSpread: 180 }
    });

    assert.deepEqual(
      broadTexture.peaks.map((peak) => [round(peak.twoTheta, 4), round(peak.relativeIntensity, 4)]),
      powder.peaks.map((peak) => [round(peak.twoTheta, 4), round(peak.relativeIntensity, 4)])
    );
  }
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
  const twoTheta100 = twoThetaFromD(4, 1);
  const result = simulateSingleCrystalPattern({
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: 1,
    twoThetaMax: 80,
    maxIndex: 2,
    fwhm: 0.18,
    rockingAcceptance: 0.5,
    omega: 0,
    orientation: {
      roll: 0,
      pitch: -90 - twoTheta100 / 2,
      yaw: 0
    }
  });

  assert.equal(result.peaks.some((peak) => peak.h === 1 && peak.k === 0 && peak.l === 0), true);
  assert.equal(result.peaks.every((peak) => peak.angularError <= 0.5), true);
});

test("single-crystal omega-2theta only keeps reflections on the detector scan plane", () => {
  const result = simulateSingleCrystalPattern({
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 0,
    twoThetaMax: 180,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 0.35,
    lorentzPolarization: true,
    omega: 20,
    orientation: { roll: 0, pitch: 0, yaw: 0 }
  });

  assert.equal(result.peaks.some((peak) => Math.abs(peak.k) === 3 && Math.abs(peak.h) === 3 && Math.abs(peak.l) === 3), false);
  for (const peak of result.peaks) {
    const q = momentumTransferForScan({
      scan: "omega-2theta",
      twoTheta: peak.twoTheta,
      wavelength: 1.5406,
      omega: 20
    });
    assert.equal(Math.abs(q.qy) < 1e-10, true);
  }
});

test("single-crystal theta-2theta mode finds Si 004 when c is aligned with lab z", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "theta-2theta",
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

test("single-crystal phi-2theta_chi scan solves detector angle and sample phi", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "phi-2theta-chi",
    cell: { a: 4, b: 4, c: 4, alpha: 90, beta: 90, gamma: 90 },
    atoms: parseAtoms("H 0 0 0"),
    wavelength: 1,
    twoThetaMin: 1,
    twoThetaMax: 40,
    maxIndex: 1,
    fwhm: 0.18,
    rockingAcceptance: 0.5,
    omega: 0,
    theta: 0,
    orientation: { roll: 0, pitch: 0, yaw: 0 }
  });

  const peak = result.peaks.find((candidate) => Math.abs(candidate.h) === 0 && Math.abs(candidate.k) === 1 && Math.abs(candidate.l) === 0);
  assert.ok(peak);
  assert.equal(round(Math.abs(peak.twoTheta), 2), 28.72);
  assert.equal(round(Math.abs(peak.detectorAzimuth), 2), 14.36);
  assert.equal(Number.isFinite(peak.phi), true);
});

test("single-crystal pole figure places Si 004 at psi near zero when c aligns with z", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "pole-figure",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 1,
    lorentzPolarization: true,
    orientation: { roll: 0, pitch: 0, yaw: 0 },
    poleFigure: { h: 0, k: 0, l: 4, psiMax: 85 }
  });

  const hottestCell = result.poleFigure.cells.reduce((best, cell) => {
    return (cell.relativeIntensity ?? 0) > (best?.relativeIntensity ?? -1) ? cell : best;
  }, null);

  assert.ok(hottestCell);
  assert.equal(hottestCell.psi <= 2, true);
});

test("single-crystal cubic 004 pole figure includes a psi ninety rim from the {001} family", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "pole-figure",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 1,
    lorentzPolarization: true,
    orientation: { roll: 0, pitch: 0, yaw: 0 },
    poleFigure: { h: 0, k: 0, l: 4, psiMax: 90 }
  });

  const rimCells = result.poleFigure.cells.filter((cell) => cell.psi === 90);
  assert.equal(rimCells.some((cell) => (cell.relativeIntensity ?? 0) > 10), true);
  assert.equal(result.poleFigure.familyMode, "family");
});

test("textured pole figure concentrates 004 intensity near psi zero", () => {
  const result = simulateXrd({
    mode: "textured-powder",
    scan: "pole-figure",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 1,
    lorentzPolarization: true,
    orientation: { roll: 0, pitch: 0, yaw: 0, texture: 1, textureSpread: 12 },
    poleFigure: { h: 0, k: 0, l: 4, psiMax: 85 }
  });

  const nearCenter = result.poleFigure.cells.find((cell) => cell.psi === 0 && cell.phi === 0);
  const nearEdge = result.poleFigure.cells.find((cell) => cell.psi >= 80 && cell.phi === 0);
  assert.ok(nearCenter);
  assert.ok(nearEdge);
  assert.equal((nearCenter.relativeIntensity ?? 0) > (nearEdge.relativeIntensity ?? 0), true);
});

test("pole figure clips psi above ninety degrees and reports the clamp", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "pole-figure",
    cell: { a: 5.431, b: 5.431, c: 5.431, alpha: 90, beta: 90, gamma: 90 },
    atoms: siliconAtoms(),
    wavelength: 1.5406,
    twoThetaMin: 10,
    twoThetaMax: 90,
    maxIndex: 8,
    fwhm: 0.18,
    rockingAcceptance: 1,
    lorentzPolarization: true,
    orientation: { roll: 0, pitch: 0, yaw: 0 },
    poleFigure: { h: 0, k: 0, l: 4, psiMax: 120, requestedPsiMax: 120 }
  });

  assert.equal(result.poleFigure.psiMax, 90);
  assert.equal(result.poleFigure.psiClamped, true);
});

test("Fd-3m asymmetric Si input expands before single-crystal theta-2theta simulation", () => {
  const result = simulateXrd({
    mode: "single-crystal",
    scan: "theta-2theta",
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

function matrixMisorientationAngle(matrix) {
  const trace = matrix[0][0] + matrix[1][1] + matrix[2][2];
  const cosine = Math.min(1, Math.max(-1, (trace - 1) / 2));
  return Math.acos(cosine) * 180 / Math.PI;
}
