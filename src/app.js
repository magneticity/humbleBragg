import { CellViewer, atomColor } from "./cell-viewer.js?v=20260618-14";
import { GeometryViewer } from "./geometry-viewer.js?v=20260616-22";
import {
  crystalliteOrientationSamples,
  energyKeVFromWavelength,
  momentumTransferForScan,
  parseAtoms,
  parseCif,
  prepareStructure,
  simulateReciprocalMap,
  simulateTexturedReciprocalIntensityMap,
  simulateXrd
} from "./xrd.js?v=20260618-10";

const form = document.querySelector("#setup-form");
const cifInput = document.querySelector("#cif-input");
const cifStatus = document.querySelector("#cif-status");
const cifSymmetrySummary = document.querySelector("#cif-symmetry-summary");
const patternCanvas = document.querySelector("#pattern-canvas");
const plotStage = document.querySelector(".plot-stage");
const simulateOverlay = document.querySelector("#simulate-overlay");
const simulateMessage = document.querySelector("#simulate-message");
const simulateButton = document.querySelector("#simulate-button");
const cellViewer = new CellViewer(document.querySelector("#cell-viewer"), { applyOrientation: false });
const geometryViewer = new GeometryViewer(document.querySelector("#geometry-viewer"));
const peaksBody = document.querySelector("#peaks-body");
const peakCount = document.querySelector("#peak-count");
const orientationReadout = document.querySelector("#orientation-readout");
const dataTitle = document.querySelector("#data-title");
const scanMinLabel = document.querySelector("#scan-min-label");
const scanMaxLabel = document.querySelector("#scan-max-label");
const peakAxisHeader = document.querySelector("#peak-axis-header");
const secondaryAngleHeader = document.querySelector("#secondary-angle-header");
const geometryModeLabel = document.querySelector("#geometry-mode-label");
const beamEnergy = document.querySelector("#beam-energy");
const expandedAtoms = document.querySelector("#expanded-atoms");
const atomsLegend = document.querySelector("#atoms-legend");
const atomsModeNote = document.querySelector("#atoms-mode-note");
const cellViewNote = document.querySelector("#cell-view-note");
const cellLegend = document.querySelector("#cell-legend");
const snapCellView = document.querySelector("#snap-cell-view");
const crystalOrientationFieldset = document.querySelector("#crystal-orientation-fieldset");
const rockingAcceptanceInput = form.elements.rockingAcceptance;
const omegaInput = form.elements.omega;
const thetaInput = form.elements.theta;
const detectorTwoThetaInput = form.elements.detectorTwoTheta;
const textureStrengthInput = form.elements.texture;
const textureSpreadInput = form.elements.textureSpread;
const calculationSummary = document.querySelector("#calculation-summary");
let importedCifSymmetryOperations = null;
let importedCifRawSpaceGroup = null;
let texturedRsmCache = null;
let lastSimulatedStateKey = null;
let lastSimulatedPayload = null;

form.addEventListener("input", handleFormInput);
cifInput.addEventListener("change", handleCifInput);
snapCellView.addEventListener("change", update);
simulateButton.addEventListener("click", () => update({ forceSimulation: true }));
update();

function readState() {
  const data = new FormData(form);
  const inputAtoms = parseAtoms(data.get("atoms"));
  const structure = prepareStructure(inputAtoms, {
    structureMode: data.get("structureMode"),
    spaceGroup: data.get("spaceGroup"),
    symmetryOperations: importedCifSymmetryOperations
  });
  return {
    cell: {
      a: number(data, "a"),
      b: number(data, "b"),
      c: number(data, "c"),
      alpha: number(data, "alpha"),
      beta: number(data, "beta"),
      gamma: number(data, "gamma")
    },
    atoms: structure.atoms,
    structure,
    structureMode: data.get("structureMode"),
    spaceGroup: data.get("spaceGroup"),
    mode: data.get("mode"),
    scan: data.get("scan"),
    plotView: data.get("plotView") ?? "pattern",
    rsmContent: data.get("rsmContent") ?? "both",
    wavelength: number(data, "wavelength"),
    twoThetaMin: number(data, "twoThetaMin"),
    twoThetaMax: number(data, "twoThetaMax"),
    fwhm: number(data, "fwhm"),
    maxIndex: number(data, "maxIndex"),
    rockingAcceptance: inputNumber("rockingAcceptance"),
    omega: inputNumber("omega"),
    theta: inputNumber("theta"),
    detectorTwoTheta: inputNumber("detectorTwoTheta"),
    autoUpdateHeavy: data.get("autoUpdateHeavy") === "on",
    lorentzPolarization: data.get("lorentzPolarization") === "on",
    orientation: {
      roll: inputNumber("roll"),
      pitch: inputNumber("pitch"),
      yaw: inputNumber("yaw"),
      texture: inputNumber("texture") / 100,
      textureSpread: inputNumber("textureSpread")
    }
  };
}

function update({ forceSimulation = false } = {}) {
  try {
    const state = readState();
    document.body.dataset.mode = state.mode;
    document.body.dataset.plotView = state.plotView;
    updateOrientationAvailability(state);
    cellViewer.configure(cellViewerOptions());
    cellViewer.update(cellViewerState(state));
    dataTitle.textContent = patternTitle(state);
    geometryModeLabel.textContent = geometryLabel(state);
    calculationSummary.textContent = calculationLabel(state);
    updateScanText(state);
    cellViewNote.textContent = snapCellView.checked
      ? (state.mode === "powder" ? "Representative crystallite orientation" : "Preferred crystallite orientation")
      : "Drag to inspect the full basis";
    beamEnergy.textContent = `${energyKeVFromWavelength(state.wavelength).toFixed(3)} keV`;
    updateStructureText(state);
    updateCifSymmetryText(state);
    updateCellLegend(state.atoms);
    orientationReadout.textContent = `${state.orientation.roll} / ${state.orientation.pitch} / ${state.orientation.yaw}`;

    const expensive = requiresManualSimulation(state);
    const stateKey = simulationStateKey(state);
    if (expensive && !state.autoUpdateHeavy && !forceSimulation && stateKey !== lastSimulatedStateKey) {
      showPendingSimulation(state);
      geometryViewer.update(state, []);
      return;
    }

    let payload = null;
    if (lastSimulatedPayload && stateKey === lastSimulatedStateKey) {
      payload = lastSimulatedPayload;
    } else {
      const result = simulateXrd(state);
      const reciprocalMap = state.plotView === "reciprocal-space-map"
        ? reciprocalMapForState(state, result)
        : null;
      payload = { result, reciprocalMap };
      lastSimulatedStateKey = stateKey;
      lastSimulatedPayload = payload;
    }

    hidePendingSimulation();
    renderSimulation(state, payload);
    geometryViewer.update(state, payload.result.peaks);
  } catch (error) {
    console.error(error);
    hidePendingSimulation();
    peakCount.textContent = error.message;
  }
}

function updateOrientationAvailability(state) {
  const disabled = state.mode === "powder";
  crystalOrientationFieldset.disabled = disabled;
  snapCellView.disabled = disabled;
  rockingAcceptanceInput.disabled = state.mode !== "single-crystal";
  omegaInput.disabled = !["omega-2theta", "phi-2theta-chi"].includes(state.scan);
  thetaInput.disabled = state.scan !== "phi-2theta-chi";
  detectorTwoThetaInput.disabled = state.scan !== "rocking-curve";
  textureStrengthInput.disabled = state.mode !== "textured-powder";
  textureSpreadInput.disabled = state.mode !== "textured-powder";
  if (disabled && snapCellView.checked) {
    snapCellView.checked = false;
  }
}

function updateScanText(state) {
  const label = scanAxisLabel(state.scan);
  scanMinLabel.textContent = `${label} min`;
  scanMaxLabel.textContent = `${label} max`;
  peakAxisHeader.textContent = label;
  secondaryAngleHeader.textContent = secondaryAxisHeader(state.scan);
}

function updateStructureText(state) {
  if (state.structureMode === "asymmetric-unit") {
    atomsLegend.textContent = "Atoms: Asymmetric Unit";
    atomsModeNote.textContent = `Enter only the unique crystallographic site(s) before ${state.spaceGroup} symmetry is applied. Multiple inequivalent sites are allowed.`;
    const duplicateText = state.structure.duplicateAtomCount > 0 ? `, ${state.structure.duplicateAtomCount} duplicates merged` : "";
    expandedAtoms.textContent = `${state.structure.inputAtomCount} input -> ${state.atoms.length} atoms${duplicateText}`;
  } else {
    atomsLegend.textContent = "Atoms: Full Basis";
    atomsModeNote.textContent = "Enter every atom in the full unit-cell basis. No symmetry expansion is applied.";
    expandedAtoms.textContent = `${state.atoms.length} atoms`;
  }
}

function handleFormInput(event) {
  if (event.target === form.elements.spaceGroup) {
    importedCifSymmetryOperations = null;
    importedCifRawSpaceGroup = null;
  }
  syncOrientationInputs(event);
  update();
}

async function handleCifInput(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const imported = parseCif(await file.text());
    for (const [key, value] of Object.entries(imported.cell)) {
      form.elements[key].value = String(value);
    }
    form.elements.atoms.value = imported.atomsText;
    form.elements.structureMode.value = imported.structureMode;
    form.elements.spaceGroup.value = imported.spaceGroup;
    importedCifSymmetryOperations = imported.symmetryOperations;
    importedCifRawSpaceGroup = imported.rawSpaceGroup;
    cifStatus.textContent = imported.warnings.length > 0
      ? `${file.name}: imported with warning - ${imported.warnings.join(" ")}`
      : `${file.name}: imported ${imported.atomsText.split("\n").length} atom site(s), ${imported.rawSpaceGroup}`;
    update();
  } catch (error) {
    cifStatus.textContent = `${file.name}: ${error.message}`;
  } finally {
    event.target.value = "";
  }
}

function syncOrientationInputs(event) {
  const axis = event.target.dataset.orientationAxis ?? event.target.dataset.orientationValue;
  if (!axis) return;

  const value = clamp(Number(event.target.value), -180, 180);
  for (const input of form.querySelectorAll(`[data-orientation-axis="${axis}"], [data-orientation-value="${axis}"]`)) {
    input.value = String(value);
  }
}

function updateCifSymmetryText(state) {
  if (importedCifRawSpaceGroup && importedCifSymmetryOperations?.length > 0) {
    cifSymmetrySummary.textContent = `${importedCifRawSpaceGroup} from CIF (${importedCifSymmetryOperations.length} operators)`;
    return;
  }
  if (importedCifRawSpaceGroup) {
    cifSymmetrySummary.textContent = `${importedCifRawSpaceGroup} from CIF (using dropdown ${state.spaceGroup})`;
    return;
  }
  cifSymmetrySummary.textContent = `Manual entry (${state.spaceGroup})`;
}

function cellViewerState(state) {
  if (snapCellView.checked) return state;
  return {
    ...state,
    orientation: {
      ...state.orientation,
      roll: 0,
      pitch: 0,
      yaw: 0
    }
  };
}

function cellViewerOptions() {
  return snapCellView.checked
    ? { applyOrientation: true, enableControls: false, view: "lab-front" }
    : { applyOrientation: false, enableControls: true, view: "oblique" };
}

function updateCellLegend(atoms) {
  const uniqueElements = [...new Set(atoms.map((atom) => atom.element))].sort();
  cellLegend.innerHTML = uniqueElements
    .map((element) => `
      <span class="atom-legend-item">
        <span class="atom-swatch" style="background:${atomColor(element)}"></span>
        <span>${element}</span>
      </span>
    `)
    .join("");
}

function renderSimulation(state, payload) {
  const { result, reciprocalMap } = payload;
  if (state.plotView === "reciprocal-space-map") {
    drawReciprocalMap(patternCanvas, reciprocalMap, state);
    const fullLabel = state.mode === "powder"
      ? "powder rings"
      : state.mode === "textured-powder" && state.scan === "phi-2theta-chi"
        ? "textured lattice loci"
      : state.mode === "textured-powder"
          ? "textured lattice arcs"
      : state.scan === "phi-2theta-chi"
        ? "lattice loci"
        : "lattice reflections";
    const count = state.rsmContent === "both"
      ? `${reciprocalMap.accessiblePoints.length} accessible / ${reciprocalMap.fullPoints.length} ${fullLabel}`
      : state.rsmContent === "accessible-only"
        ? `${reciprocalMap.accessiblePoints.length} accessible reflections`
        : `${reciprocalMap.fullPoints.length} ${fullLabel}`;
    peakCount.textContent = count;
    peaksBody.innerHTML = "";
    return;
  }

  drawPattern(patternCanvas, result.profile, result.peaks, state);
  const visiblePeaks = displayablePeaks(result.peaks);
  renderPeaks(visiblePeaks, state);
  peakCount.textContent = `${visiblePeaks.length} peaks`;
}

function requiresManualSimulation(state) {
  return state.scan === "rocking-curve"
    || (state.plotView === "reciprocal-space-map" && state.mode === "textured-powder");
}

function showPendingSimulation(state) {
  plotStage.classList.add("is-pending");
  simulateOverlay.hidden = false;
  simulateMessage.textContent = pendingSimulationMessage(state);
  peakCount.textContent = "Simulation required";
  peaksBody.innerHTML = "";
}

function hidePendingSimulation() {
  plotStage.classList.remove("is-pending");
  simulateOverlay.hidden = true;
}

function pendingSimulationMessage(state) {
  if (state.scan === "rocking-curve") {
    return "Automatic updates are off for heavy calculations. Adjust the setup, then run the rocking-curve calculation when you're ready.";
  }
  if (state.plotView === "reciprocal-space-map" && state.mode === "textured-powder") {
    return "Automatic updates are off for heavy calculations. Change the texture or scan settings, then simulate the reciprocal-space map.";
  }
  return "This calculation updates on demand.";
}

function simulationStateKey(state) {
  return JSON.stringify({
    cell: state.cell,
    atoms: state.atoms,
    structureMode: state.structureMode,
    spaceGroup: state.spaceGroup,
    mode: state.mode,
    scan: state.scan,
    plotView: state.plotView,
    rsmContent: state.rsmContent,
    wavelength: state.wavelength,
    twoThetaMin: state.twoThetaMin,
    twoThetaMax: state.twoThetaMax,
    fwhm: state.fwhm,
    maxIndex: state.maxIndex,
    rockingAcceptance: state.rockingAcceptance,
    omega: state.omega,
    theta: state.theta,
    detectorTwoTheta: state.detectorTwoTheta,
    lorentzPolarization: state.lorentzPolarization,
    orientation: state.orientation,
    cifSymmetryOperations: importedCifSymmetryOperations,
    cifSpaceGroup: importedCifRawSpaceGroup
  });
}

function drawPattern(canvas, profile, peaks, state) {
  const ctx = resizeCanvasToDisplaySize(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = { left: 70, right: 24, top: 26, bottom: 70 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#d5dbe7";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 5; i += 1) {
    const y = pad.top + (plotHeight * i) / 5;
    line(ctx, pad.left, y, width - pad.right, y);
  }

  const xTicks = axisTicks(state.twoThetaMin, state.twoThetaMax, 8);
  for (const tick of xTicks) {
    const x = pad.left + ((tick - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    line(ctx, x, pad.top, x, height - pad.bottom);
  }

  ctx.strokeStyle = "#202938";
  ctx.lineWidth = 2;
  ctx.beginPath();
  profile.forEach((point, index) => {
    const x = pad.left + ((point.x - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    const y = pad.top + (1 - point.y / 100) * plotHeight;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.strokeStyle = "#d45a3a";
  ctx.lineWidth = 1;
  peaks.slice(0, 80).forEach((peak) => {
    const x = pad.left + ((peak.twoTheta - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    const y = pad.top + (1 - peak.relativeIntensity / 100) * plotHeight;
    line(ctx, x, height - pad.bottom, x, y);
  });

  ctx.strokeStyle = "#4c5668";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#202938";
  ctx.font = "15px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of xTicks) {
    const x = pad.left + ((tick - state.twoThetaMin) / (state.twoThetaMax - state.twoThetaMin)) * plotWidth;
    line(ctx, x, height - pad.bottom, x, height - pad.bottom + 6);
    ctx.fillText(formatAxisTick(tick), x, height - pad.bottom + 10);
  }

  ctx.fillStyle = "#4c5668";
  ctx.font = "20px system-ui";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(scanAxisLabel(state.scan), pad.left + plotWidth / 2 - 42, height - 12);
  ctx.save();
  ctx.translate(24, pad.top + plotHeight / 2 + 54);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("relative intensity", 0, 0);
  ctx.restore();
}

function drawReciprocalMap(canvas, reciprocalMap, state) {
  const ctx = resizeCanvasToDisplaySize(canvas);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const pad = { left: 70, right: 24, top: 26, bottom: 70 };
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const axes = reciprocalAxesForState(state);
  const { fullPoints, accessiblePoints, intensityMap } = reciprocalMap;
  const points = pointsForRsmContent(state.rsmContent, fullPoints, accessiblePoints);
  const overlay = qProbeOverlay(state);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f7f8fb";
  ctx.fillRect(0, 0, width, height);

  const extentPoints = [...points, ...overlayExtentPoints(overlay)];
  const qExtent = Math.max(
    0.25,
    ...extentPoints.map((point) => Math.max(Math.abs(point[axes.xKey] ?? 0), Math.abs(point[axes.yKey] ?? 0)))
  );
  const qMin = -qExtent;
  const qMax = qExtent;
  const qToX = (q) => pad.left + ((q - qMin) / (qMax - qMin)) * plotWidth;
  const qToY = (q) => pad.top + (1 - (q - qMin) / (qMax - qMin)) * plotHeight;

  if (intensityMap && state.rsmContent !== "accessible-only") {
    drawRsmHeatmap(ctx, intensityMap, qToX, qToY);
  }

  ctx.strokeStyle = "#d5dbe7";
  ctx.lineWidth = 1;
  const ticks = axisTicks(qMin, qMax, 8);
  for (const tick of ticks) {
    const x = qToX(tick);
    const y = qToY(tick);
    line(ctx, x, pad.top, x, height - pad.bottom);
    line(ctx, pad.left, y, width - pad.right, y);
  }

  const xZero = qToX(0);
  const yZero = qToY(0);
  ctx.strokeStyle = "#6d7686";
  ctx.lineWidth = 1.5;
  line(ctx, xZero, pad.top, xZero, height - pad.bottom);
  line(ctx, pad.left, yZero, width - pad.right, yZero);

  drawQProbeOverlay(ctx, overlay, qToX, qToY, axes);

  if (state.rsmContent === "both") {
    drawRsmPoints(ctx, fullPoints, axes, qToX, qToY, "rgba(76, 86, 104, ALPHA)", 0.7, 3.2, 0.08, 0.35);
    drawRsmPoints(ctx, accessiblePoints, axes, qToX, qToY, "rgba(212, 90, 58, ALPHA)", 1.6, 4.6, 0.25, 0.85);
  } else if (state.rsmContent === "accessible-only") {
    drawRsmPoints(ctx, accessiblePoints, axes, qToX, qToY, "rgba(212, 90, 58, ALPHA)", 1.6, 4.6, 0.25, 0.85);
  } else {
    drawRsmPoints(ctx, fullPoints, axes, qToX, qToY, "rgba(76, 86, 104, ALPHA)", 0.8, 3.8, 0.12, 0.42);
  }

  ctx.strokeStyle = "#4c5668";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#202938";
  ctx.font = "15px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (const tick of ticks) {
    const x = qToX(tick);
    line(ctx, x, height - pad.bottom, x, height - pad.bottom + 6);
    ctx.fillText(formatAxisTick(tick), x, height - pad.bottom + 10);
  }

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const tick of ticks) {
    const y = qToY(tick);
    line(ctx, pad.left - 6, y, pad.left, y);
    ctx.fillText(formatAxisTick(tick), pad.left - 10, y);
  }

  ctx.fillStyle = "#4c5668";
  ctx.font = "20px system-ui";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`${axes.xLabel} (1/A)`, pad.left + plotWidth / 2 - 42, height - 12);
  ctx.save();
  ctx.translate(24, pad.top + plotHeight / 2 + 40);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${axes.yLabel} (1/A)`, 0, 0);
  ctx.restore();
}

function drawQProbeOverlay(ctx, overlay, qToX, qToY, axes) {
  if (!overlay) return;

  if (overlay.type === "annulus") {
    const rOuter = Math.abs(qToX(overlay.qMax) - qToX(0));
    const rInner = Math.abs(qToX(overlay.qMin) - qToX(0));
    const cx = qToX(0);
    const cy = qToY(0);
    ctx.fillStyle = "rgba(47, 95, 168, 0.11)";
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.strokeStyle = "rgba(47, 95, 168, 0.5)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.stroke();
    if (rInner > 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
      ctx.stroke();
    }
    return;
  }

  if (overlay.type === "path" && overlay.points.length > 1) {
    ctx.strokeStyle = "rgba(47, 95, 168, 0.75)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    overlay.points.forEach((point, index) => {
      const x = qToX(point[axes.xKey] ?? 0);
      const y = qToY(point[axes.yKey] ?? 0);
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

function drawRsmHeatmap(ctx, intensityMap, qToX, qToY) {
  const halfStep = intensityMap.qExtent / Math.max(intensityMap.gridSize - 1, 1);
  for (const cell of intensityMap.cells) {
    const intensity = clamp((cell.relativeIntensity ?? 0) / 100, 0, 1);
    if (intensity < 0.02) continue;
    const x0 = qToX(cell.x - halfStep);
    const x1 = qToX(cell.x + halfStep);
    const y0 = qToY(cell.y - halfStep);
    const y1 = qToY(cell.y + halfStep);
    ctx.fillStyle = `rgba(76, 86, 104, ${0.03 + 0.3 * intensity})`;
    ctx.fillRect(
      Math.min(x0, x1),
      Math.min(y0, y1),
      Math.abs(x1 - x0) + 1,
      Math.abs(y1 - y0) + 1
    );
  }
}

function reciprocalMapForState(state, result) {
  const fullMap = fullReciprocalMapForState(state);
  const intensityMap = texturedIntensityMapForState(state, fullMap);
  const accessible = reciprocalPointsFromPeaks(state, result.peaks);
  return {
    fullPoints: fullMap,
    accessiblePoints: accessible,
    intensityMap
  };
}

function texturedIntensityMapForState(state, fullMap) {
  if (state.mode !== "textured-powder") return null;
  const extentPoints = fullMap;
  const qExtent = Math.max(
    0.25,
    ...extentPoints.map((point) => {
      if (state.scan === "phi-2theta-chi") {
        return point.kind === "phi-sweep-ring"
          ? Math.abs(point.qxy ?? 0)
          : Math.max(Math.abs(point.qx ?? 0), Math.abs(point.qy ?? 0));
      }
      if (point.kind === "powder-ring") return Math.abs(point.qMagnitude ?? 0);
      if (point.kind === "textured-arc") return Math.abs(point.qMagnitude ?? 0);
      return Math.max(Math.abs(point.qx ?? 0), Math.abs(point.qz ?? 0));
    })
  );

  const cacheKey = JSON.stringify({
    cell: state.cell,
    maxIndex: state.maxIndex,
    scan: state.scan,
    qExtent: Number(qExtent.toFixed(4)),
    orientation: state.orientation,
    atomCount: state.atoms.length,
    atomsText: state.atoms.map((atom) => `${atom.element}:${atom.x},${atom.y},${atom.z},${atom.bIso ?? ""},${atom.fp ?? ""},${atom.fpp ?? ""}`).join("|")
  });
  if (texturedRsmCache?.key === cacheKey) {
    return texturedRsmCache.value;
  }

  const map = simulateTexturedReciprocalIntensityMap({
    cell: state.cell,
    atoms: state.atoms,
    maxIndex: state.maxIndex,
    orientation: state.orientation,
    scan: state.scan,
    qExtent,
    gridSize: texturedRsmGridSize(state)
  });
  texturedRsmCache = {
    key: cacheKey,
    value: map
  };
  return map;
}

function texturedRsmGridSize(state) {
  if (state.scan === "phi-2theta-chi") return 104;
  if ((state.orientation.textureSpread ?? 0) >= 90) return 80;
  return 96;
}

function fullReciprocalMapForState(state) {
  if (state.mode === "powder") {
    return powderRingsFromLatticePoints(simulateReciprocalMap({ ...state, orientation: null }).points);
  }
  if (state.mode === "textured-powder") {
    return texturedReciprocalMapForState(state);
  }
  const latticePoints = simulateReciprocalMap({ ...state, orientation: state.orientation }).points;
  return state.scan === "phi-2theta-chi"
    ? phiSweepRingsFromLatticePoints(latticePoints)
    : latticePoints;
}

function texturedReciprocalMapForState(state) {
  const textureStrength = clamp(state.orientation.texture ?? 0, 0, 1);
  const displayPoints = [];
  const randomWeight = 1 - textureStrength;

  if (randomWeight > 1e-9) {
    const powderBase = state.scan === "phi-2theta-chi"
      ? phiSweepRingsFromLatticePoints(simulateReciprocalMap({ ...state, orientation: null }).points)
      : powderRingsFromLatticePoints(simulateReciprocalMap({ ...state, orientation: null }).points);
    displayPoints.push(...powderBase.map((point) => ({
      ...point,
      intensity: (point.intensity ?? 0) * randomWeight,
      relativeIntensity: (point.relativeIntensity ?? 0) * randomWeight
    })));
  }

  if (textureStrength > 1e-9) {
    if (state.scan === "phi-2theta-chi") {
      const texturedSamples = crystalliteOrientationSamples(state.orientation, { density: "display" });
      const totalWeight = texturedSamples.reduce((sum, sample) => sum + sample.weight, 0) || 1;
      for (const sample of texturedSamples) {
        displayPoints.push(
          ...weightedDisplayPointsForOrientation(
            state,
            sample.orientation,
            textureStrength * sample.weight / totalWeight
          )
        );
      }
    } else {
      const baseLattice = simulateReciprocalMap({ ...state, orientation: state.orientation }).points;
      displayPoints.push(
        ...texturedArcsFromLatticePoints(baseLattice, state.orientation.textureSpread ?? 0, textureStrength)
      );
    }
  }

  return aggregateDisplayPoints(displayPoints);
}

function weightedDisplayPointsForOrientation(state, orientation, weight) {
  const latticePoints = simulateReciprocalMap({ ...state, orientation }).points;
  const displayPoints = state.scan === "phi-2theta-chi"
    ? phiSweepRingsFromLatticePoints(latticePoints)
    : latticePoints;
  return displayPoints.map((point) => ({
    ...point,
    intensity: (point.intensity ?? 0) * weight,
    relativeIntensity: (point.relativeIntensity ?? 0) * weight
  }));
}

function aggregateDisplayPoints(points) {
  const groups = new Map();
  for (const point of points) {
    const key = displayPointKey(point);
    const existing = groups.get(key);
    if (existing) {
      existing.intensity += point.intensity ?? 0;
      existing.multiplicity += point.multiplicity ?? 1;
      continue;
    }
    groups.set(key, {
      ...point,
      intensity: point.intensity ?? 0,
      multiplicity: point.multiplicity ?? 1
    });
  }

  const aggregated = [...groups.values()];
  const maxIntensity = Math.max(...aggregated.map((point) => point.intensity), 1);
  for (const point of aggregated) {
    point.relativeIntensity = 100 * point.intensity / maxIntensity;
  }
  aggregated.sort((a, b) => {
    const aMetric = pointSortMetric(a);
    const bMetric = pointSortMetric(b);
    return aMetric - bMetric;
  });
  return aggregated;
}

function displayPointKey(point) {
  if (point.kind === "powder-ring") return `powder|${(point.qMagnitude ?? 0).toFixed(5)}`;
  if (point.kind === "phi-sweep-ring") return `phi|${(point.qxy ?? 0).toFixed(5)}`;
  if (point.kind === "textured-arc") {
    return [
      "arc",
      (point.qMagnitude ?? 0).toFixed(5),
      (point.centerAngle ?? 0).toFixed(5),
      (point.arcHalfWidth ?? 0).toFixed(5)
    ].join("|");
  }
  return [
    "point",
    (point.qx ?? 0).toFixed(5),
    (point.qy ?? 0).toFixed(5),
    (point.qz ?? 0).toFixed(5)
  ].join("|");
}

function pointSortMetric(point) {
  if (point.kind === "powder-ring") return point.qMagnitude ?? 0;
  if (point.kind === "phi-sweep-ring") return point.qxy ?? 0;
  if (point.kind === "textured-arc") return point.qMagnitude ?? 0;
  return Math.hypot(point.qx ?? 0, point.qy ?? 0, point.qz ?? 0);
}

function pointsForRsmContent(rsmContent, fullPoints, accessiblePoints) {
  if (rsmContent === "accessible-only") return accessiblePoints;
  if (rsmContent === "full-lattice") return fullPoints;
  return [...fullPoints, ...accessiblePoints];
}

function drawRsmPoints(ctx, points, axes, qToX, qToY, colorTemplate, minRadius, maxRadius, minAlpha, maxAlpha) {
  for (const point of points) {
    const intensity = clamp((point.relativeIntensity ?? 0) / 100, 0, 1);
    const radius = minRadius + (maxRadius - minRadius) * intensity;
    const alpha = minAlpha + (maxAlpha - minAlpha) * intensity;
    if (point.kind === "textured-arc") {
      const arcPoints = sampleTexturedArc(point, 48);
      if (arcPoints.length < 2) continue;
      ctx.strokeStyle = colorTemplate.replace("ALPHA", String(alpha));
      ctx.lineWidth = radius;
      ctx.beginPath();
      arcPoints.forEach((arcPoint, index) => {
        const x = qToX(arcPoint.qx);
        const y = qToY(arcPoint.qz);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      continue;
    }
    if (point.kind === "powder-ring" || point.kind === "phi-sweep-ring") {
      const centerX = qToX(0);
      const centerY = qToY(0);
      const ringRadius = point.kind === "powder-ring" ? (point.qMagnitude ?? 0) : (point.qxy ?? 0);
      const ringRadiusX = Math.abs(qToX(ringRadius) - centerX);
      const ringRadiusY = Math.abs(qToY(ringRadius) - centerY);
      if (ringRadiusX < 0.5 || ringRadiusY < 0.5) continue;
      ctx.strokeStyle = colorTemplate.replace("ALPHA", String(alpha));
      ctx.lineWidth = radius;
      ctx.beginPath();
      ctx.ellipse(centerX, centerY, ringRadiusX, ringRadiusY, 0, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }

    const x = qToX(point[axes.xKey] ?? 0);
    const y = qToY(point[axes.yKey] ?? 0);
    ctx.fillStyle = colorTemplate.replace("ALPHA", String(alpha));
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function powderRingsFromLatticePoints(points) {
  const rings = new Map();
  for (const point of points) {
    const qMagnitude = point.qMagnitude ?? Math.hypot(point.qx ?? 0, point.qy ?? 0, point.qz ?? 0);
    if (!Number.isFinite(qMagnitude) || qMagnitude <= 0) continue;
    const key = qMagnitude.toFixed(5);
    const existing = rings.get(key);
    if (existing) {
      existing.relativeIntensity = Math.max(existing.relativeIntensity, point.relativeIntensity ?? 0);
      existing.intensity += point.intensity ?? 0;
      existing.multiplicity += 1;
      continue;
    }
    rings.set(key, {
      kind: "powder-ring",
      h: point.h,
      k: point.k,
      l: point.l,
      qx: qMagnitude,
      qy: qMagnitude,
      qz: qMagnitude,
      qxy: qMagnitude,
      qMagnitude,
      intensity: point.intensity ?? 0,
      relativeIntensity: point.relativeIntensity ?? 0,
      multiplicity: 1
    });
  }
  return [...rings.values()].sort((a, b) => a.qMagnitude - b.qMagnitude);
}

function phiSweepRingsFromLatticePoints(points) {
  const rings = new Map();
  for (const point of points) {
    const qxy = point.qxy ?? Math.hypot(point.qx ?? 0, point.qy ?? 0);
    if (!Number.isFinite(qxy) || qxy <= 1e-10) continue;
    const key = qxy.toFixed(5);
    const existing = rings.get(key);
    if (existing) {
      existing.relativeIntensity = Math.max(existing.relativeIntensity, point.relativeIntensity ?? 0);
      existing.intensity += point.intensity ?? 0;
      existing.multiplicity += 1;
      continue;
    }
    rings.set(key, {
      kind: "phi-sweep-ring",
      h: point.h,
      k: point.k,
      l: point.l,
      qx: qxy,
      qy: qxy,
      qz: point.qz ?? 0,
      qxy,
      qMagnitude: point.qMagnitude ?? Math.hypot(qxy, point.qz ?? 0),
      intensity: point.intensity ?? 0,
      relativeIntensity: point.relativeIntensity ?? 0,
      multiplicity: 1
    });
  }
  return [...rings.values()].sort((a, b) => a.qxy - b.qxy);
}

function texturedArcsFromLatticePoints(points, spreadDegrees, weight = 1) {
  const arcs = new Map();
  const arcHalfWidth = Math.max(0, Math.min(spreadDegrees, 180)) * Math.PI / 180;
  for (const point of points) {
    const qMagnitude = point.qMagnitude ?? Math.hypot(point.qx ?? 0, point.qy ?? 0, point.qz ?? 0);
    if (!Number.isFinite(qMagnitude) || qMagnitude <= 1e-10) continue;
    const centerAngle = Math.atan2(point.qz ?? 0, point.qx ?? 0);
    const key = [
      qMagnitude.toFixed(5),
      centerAngle.toFixed(5),
      arcHalfWidth.toFixed(5)
    ].join("|");
    const existing = arcs.get(key);
    if (existing) {
      existing.intensity += (point.intensity ?? 0) * weight;
      existing.multiplicity += 1;
      continue;
    }
    arcs.set(key, {
      kind: "textured-arc",
      h: point.h,
      k: point.k,
      l: point.l,
      qx: point.qx ?? 0,
      qy: point.qy ?? 0,
      qz: point.qz ?? 0,
      qMagnitude,
      centerAngle,
      arcHalfWidth,
      intensity: (point.intensity ?? 0) * weight,
      relativeIntensity: point.relativeIntensity ?? 0,
      multiplicity: 1
    });
  }
  return [...arcs.values()].sort((a, b) => a.qMagnitude - b.qMagnitude || a.centerAngle - b.centerAngle);
}

function sampleTexturedArc(point, sampleCount = 48) {
  if (point.kind !== "textured-arc") return [];
  if (!Number.isFinite(point.qMagnitude) || point.qMagnitude <= 0) return [];
  const halfWidth = point.arcHalfWidth ?? 0;
  if (halfWidth <= 1e-9) {
    return [{
      qx: point.qMagnitude * Math.cos(point.centerAngle),
      qz: point.qMagnitude * Math.sin(point.centerAngle)
    }];
  }
  const start = point.centerAngle - halfWidth;
  const stop = point.centerAngle + halfWidth;
  const points = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const fraction = index / Math.max(sampleCount - 1, 1);
    const angle = start + (stop - start) * fraction;
    points.push({
      qx: point.qMagnitude * Math.cos(angle),
      qz: point.qMagnitude * Math.sin(angle)
    });
  }
  return points;
}

function reciprocalPointsFromPeaks(state, peaks) {
  const points = peaks
    .map((peak) => reciprocalPointFromPeak(state, peak))
    .filter(Boolean)
    .map((point) => ({
      ...point,
      relativeIntensity: clamp(point.relativeIntensity, 0, 100)
    }));

  points.sort((a, b) => b.relativeIntensity - a.relativeIntensity);
  return points;
}

function reciprocalPointFromPeak(state, peak) {
  if (![peak.h, peak.k, peak.l].every((value) => Number.isFinite(value))) return null;
  const intensity = Number.isFinite(peak.relativeIntensity) ? peak.relativeIntensity : 0;
  const q = qLabForScan(state, peak.twoTheta);
  return { ...q, relativeIntensity: intensity };
}

function reciprocalAxesForState(state) {
  if (state.scan === "phi-2theta-chi") {
    return { xKey: "qx", yKey: "qy", xLabel: "Qx", yLabel: "Qy" };
  }
  return { xKey: "qx", yKey: "qz", xLabel: "Qx", yLabel: "Qz" };
}

function qProbeOverlay(state) {
  const samples = sampleRange(state.twoThetaMin, state.twoThetaMax, 160);
  return {
    type: "path",
    points: samples.map((twoTheta) => qLabForScan(state, twoTheta))
  };
}

function qLabForScan(state, twoTheta) {
  return momentumTransferForScan({
    scan: state.scan,
    twoTheta: state.scan === "rocking-curve" ? state.detectorTwoTheta : twoTheta,
    wavelength: state.wavelength,
    omega: state.scan === "rocking-curve" ? twoTheta : state.omega,
    theta: state.theta
  });
}

function overlayExtentPoints(overlay) {
  if (!overlay) return [];
  if (overlay.type === "path") return overlay.points;
  if (overlay.type === "annulus") {
    return [
      { qx: -overlay.qMax, qy: -overlay.qMax, qz: -overlay.qMax },
      { qx: overlay.qMax, qy: overlay.qMax, qz: overlay.qMax }
    ];
  }
  return [];
}

function sampleRange(min, max, sampleCount) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0];
  if (Math.abs(max - min) < 1e-9) return [min];
  const samples = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const fraction = index / (sampleCount - 1);
    samples.push(min + (max - min) * fraction);
  }
  return samples;
}

function axisTicks(min, max, targetCount = 8) {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return [min];
  const ascending = max > min;
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  const step = niceTickStep((high - low) / targetCount);
  const ticks = [];
  const first = Math.ceil(low / step) * step;
  for (let tick = first; tick <= high + step * 0.5; tick += step) {
    if (tick >= low - step * 0.5 && tick <= high + step * 0.5) {
      ticks.push(roundAxisTick(tick));
    }
  }
  return ascending ? ticks : ticks.reverse();
}

function niceTickStep(rawStep) {
  const exponent = Math.floor(Math.log10(rawStep));
  const fraction = rawStep / 10 ** exponent;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return niceFraction * 10 ** exponent;
}

function roundAxisTick(value) {
  return Math.abs(value) < 1e-10 ? 0 : Number(value.toFixed(10));
}

function formatAxisTick(value) {
  return Math.abs(value) >= 10 || Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1);
}

function resizeCanvasToDisplaySize(canvas) {
  const ctx = canvas.getContext("2d");
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const displayWidth = Math.max(1, Math.round(rect.width));
  const displayHeight = Math.max(1, Math.round(rect.height));
  const pixelWidth = Math.round(displayWidth * dpr);
  const pixelHeight = Math.round(displayHeight * dpr);

  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function renderPeaks(peaks, state) {
  const isSingleCrystal = isSingleCrystalMode(state);
  peaksBody.innerHTML = peaks
    .slice(0, 18)
    .map((peak) => `
      <tr>
        <td>${peak.h} ${peak.k} ${peak.l}</td>
        <td>${peak.d.toFixed(4)}</td>
        <td>${peak.twoTheta.toFixed(3)}</td>
        <td>${peak.relativeIntensity.toFixed(1)}</td>
        <td class="single-crystal-only">${isSingleCrystal ? peak.angularError.toFixed(3) : ""}</td>
        <td class="single-crystal-only">${isSingleCrystal ? secondaryAngleValue(peak, state) : ""}</td>
      </tr>
    `)
    .join("");
}

function displayablePeaks(peaks) {
  return peaks.filter((peak) => (peak.relativeIntensity ?? 0) >= 0.05);
}

function isSingleCrystalMode(state) {
  return state.mode === "single-crystal";
}

function secondaryAngleValue(peak, state) {
  if (state.scan === "phi-2theta-chi") return peak.phi?.toFixed(1) ?? "";
  if (state.scan === "rocking-curve") return (peak.detectorTwoTheta ?? state.detectorTwoTheta).toFixed(1);
  return peak.detectorAzimuth.toFixed(1);
}

function patternTitle(state) {
  if (state.plotView === "reciprocal-space-map") return "Reciprocal-Space Map";
  const scanTitle = scanTitleText(state.scan);
  if (state.mode === "single-crystal") return `Single-Crystal ${scanTitle}`;
  if (state.mode === "textured-powder") return `Textured Powder ${scanTitle}`;
  return `Powder ${scanTitle}`;
}

function geometryLabel(state) {
  if (state.mode === "single-crystal" && state.scan === "phi-2theta-chi") return "in-plane scan about lab z";
  if (state.mode === "single-crystal" && state.scan === "omega-2theta") return "fixed-omega beam plus oriented reciprocal lattice";
  if (state.mode === "single-crystal" && state.scan === "rocking-curve") return "rocking scan with fixed detector 2theta";
  if (state.mode === "single-crystal") return "symmetric single-crystal scan in the x-z plane";
  if (state.mode === "textured-powder") return "powder rings weighted by preferred orientation";
  if (state.scan === "omega-2theta") return "ideal powder fixed-omega 2theta scan";
  if (state.scan === "rocking-curve") return "rocking scan through powder or texture ensemble";
  if (state.scan === "phi-2theta-chi") return "ideal powder in-plane scan";
  return "ideal powder theta-2theta scan";
}

function calculationLabel(state) {
  if (state.plotView === "reciprocal-space-map") {
    const axes = reciprocalAxesForState(state);
    const fullLayerText = state.mode === "powder"
      ? "powder rings"
      : state.mode === "textured-powder" && state.scan === "phi-2theta-chi"
        ? "textured phi-swept lattice loci"
      : state.mode === "textured-powder"
          ? "textured reciprocal-lattice arcs"
      : state.scan === "phi-2theta-chi"
        ? "phi-swept lattice loci"
        : "full reciprocal lattice";
    const contentText = state.rsmContent === "accessible-only"
      ? "accessible reflections"
      : state.rsmContent === "full-lattice"
        ? fullLayerText
        : `accessible plus ${fullLayerText}`;
    return `Reciprocal-space map: lab ${axes.xLabel}-${axes.yLabel}, ${contentText}, max hkl ${state.maxIndex}`;
  }
  const scan = state.scan === "omega-2theta"
    ? "fixed-omega 2theta"
    : state.scan === "phi-2theta-chi"
      ? "phi-2theta_chi"
      : state.scan === "rocking-curve"
        ? "rocking curve"
        : "theta-2theta";
  if (state.mode === "single-crystal" && state.scan === "phi-2theta-chi") return `Single crystal, ${scan}: omega ${state.omega} deg, theta ${state.theta} deg`;
  if (state.scan === "rocking-curve") return `${modeLabel(state.mode)}, ${scan}: detector 2theta ${state.detectorTwoTheta} deg`;
  if (state.scan === "omega-2theta") return `${modeLabel(state.mode)}, ${scan}: omega ${state.omega} deg`;
  if (state.mode === "single-crystal") return `Single crystal, ${scan}: orientation plus rocking acceptance`;
  if (state.mode === "textured-powder") return `Textured powder, ${scan}: Gaussian orientation distribution`;
  return `Powder, ${scan}: random crystallite orientation`;
}

function scanTitleText(scan) {
  if (scan === "omega-2theta") return "Fixed-Omega 2Theta";
  if (scan === "phi-2theta-chi") return "Phi-2Theta_chi";
  if (scan === "rocking-curve") return "Rocking Curve";
  return "Theta-2Theta";
}

function scanAxisLabel(scan) {
  if (scan === "phi-2theta-chi") return "2theta_chi";
  if (scan === "rocking-curve") return "omega";
  return "2theta";
}

function secondaryAxisHeader(scan) {
  if (scan === "phi-2theta-chi") return "Phi";
  if (scan === "rocking-curve") return "2theta";
  return "Azim.";
}

function modeLabel(mode) {
  if (mode === "textured-powder") return "Textured powder";
  if (mode === "single-crystal") return "Single crystal";
  return "Powder";
}

function number(data, key) {
  return Number(data.get(key));
}

function inputNumber(name) {
  return Number(form.elements[name].value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : 0));
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
