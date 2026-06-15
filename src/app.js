import { CellViewer } from "./cell-viewer.js?v=20260615-8";
import { GeometryViewer } from "./geometry-viewer.js?v=20260615-8";
import { energyKeVFromWavelength, parseAtoms, parseCif, prepareStructure, simulateXrd } from "./xrd.js?v=20260615-8";

const form = document.querySelector("#setup-form");
const simulateButton = document.querySelector("#simulate-button");
const cifInput = document.querySelector("#cif-input");
const cifStatus = document.querySelector("#cif-status");
const cifSymmetrySummary = document.querySelector("#cif-symmetry-summary");
const patternCanvas = document.querySelector("#pattern-canvas");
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
const snapCellView = document.querySelector("#snap-cell-view");
const crystalOrientationFieldset = document.querySelector("#crystal-orientation-fieldset");
const rockingAcceptanceInput = form.elements.rockingAcceptance;
const omegaInput = form.elements.omega;
const thetaInput = form.elements.theta;
const textureStrengthInput = form.elements.texture;
const textureSpreadInput = form.elements.textureSpread;
const calculationSummary = document.querySelector("#calculation-summary");
let importedCifSymmetryOperations = null;
let importedCifRawSpaceGroup = null;

simulateButton.addEventListener("click", update);
form.addEventListener("input", handleFormInput);
cifInput.addEventListener("change", handleCifInput);
snapCellView.addEventListener("change", update);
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
    wavelength: number(data, "wavelength"),
    twoThetaMin: number(data, "twoThetaMin"),
    twoThetaMax: number(data, "twoThetaMax"),
    fwhm: number(data, "fwhm"),
    maxIndex: number(data, "maxIndex"),
    rockingAcceptance: inputNumber("rockingAcceptance"),
    omega: inputNumber("omega"),
    theta: inputNumber("theta"),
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

function update() {
  try {
    const state = readState();
    const result = simulateXrd(state);
    updateOrientationAvailability(state);
    drawPattern(patternCanvas, result.profile, result.peaks, state);
    cellViewer.configure(cellViewerOptions());
    cellViewer.update(cellViewerState(state));
    geometryViewer.update(state, result.peaks);
    renderPeaks(result.peaks, state);
    peakCount.textContent = `${result.peaks.length} peaks`;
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
    orientationReadout.textContent = `${state.orientation.roll} / ${state.orientation.pitch} / ${state.orientation.yaw}`;
  } catch (error) {
    console.error(error);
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
  textureStrengthInput.disabled = state.mode !== "textured-powder";
  textureSpreadInput.disabled = state.mode !== "textured-powder";
  if (disabled && snapCellView.checked) {
    snapCellView.checked = false;
  }
}

function updateScanText(state) {
  const label = state.scan === "phi-2theta-chi" ? "2theta_chi" : "2theta";
  scanMinLabel.textContent = `${label} min`;
  scanMaxLabel.textContent = `${label} max`;
  peakAxisHeader.textContent = label;
  secondaryAngleHeader.textContent = state.scan === "phi-2theta-chi" ? "Phi" : "Azim.";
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
  ctx.fillText(state.scan === "phi-2theta-chi" ? "2theta_chi" : "2theta", pad.left + plotWidth / 2 - 42, height - 12);
  ctx.save();
  ctx.translate(24, pad.top + plotHeight / 2 + 54);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("relative intensity", 0, 0);
  ctx.restore();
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
  document.body.dataset.mode = state.mode;
}

function isSingleCrystalMode(state) {
  return state.mode === "single-crystal";
}

function secondaryAngleValue(peak, state) {
  if (state.scan === "phi-2theta-chi") return peak.phi?.toFixed(1) ?? "";
  return peak.detectorAzimuth.toFixed(1);
}

function patternTitle(state) {
  const scanTitle = scanTitleText(state.scan);
  if (state.mode === "single-crystal") return `Single-Crystal ${scanTitle}`;
  if (state.mode === "textured-powder") return `Textured Powder ${scanTitle}`;
  return `Powder ${scanTitle}`;
}

function geometryLabel(state) {
  if (state.mode === "single-crystal" && state.scan === "phi-2theta-chi") return "in-plane scan about lab z";
  if (state.mode === "single-crystal" && state.scan === "omega-2theta") return "omega-set beam plus oriented reciprocal lattice";
  if (state.mode === "single-crystal") return "symmetric single-crystal scan in the x-z plane";
  if (state.mode === "textured-powder") return "powder rings weighted by preferred orientation";
  if (state.scan === "omega-2theta") return "ideal powder omega-2theta scan";
  if (state.scan === "phi-2theta-chi") return "ideal powder in-plane scan";
  return "ideal powder theta-2theta scan";
}

function calculationLabel(state) {
  const scan = state.scan === "omega-2theta" ? "omega-2theta" : state.scan === "phi-2theta-chi" ? "phi-2theta_chi" : "theta-2theta";
  if (state.mode === "single-crystal" && state.scan === "phi-2theta-chi") return `Single crystal, ${scan}: omega ${state.omega} deg, theta ${state.theta} deg`;
  if (state.scan === "omega-2theta") return `${modeLabel(state.mode)}, ${scan}: omega ${state.omega} deg`;
  if (state.mode === "single-crystal") return `Single crystal, ${scan}: orientation plus rocking acceptance`;
  if (state.mode === "textured-powder") return `Textured powder, ${scan}: Gaussian orientation distribution`;
  return `Powder, ${scan}: random crystallite orientation`;
}

function scanTitleText(scan) {
  if (scan === "omega-2theta") return "Omega-2Theta";
  if (scan === "phi-2theta-chi") return "Phi-2Theta_chi";
  return "Theta-2Theta";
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
