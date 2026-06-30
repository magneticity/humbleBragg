import * as THREE from "../node_modules/three/build/three.module.js";
import { OrbitControls } from "../node_modules/three/examples/jsm/controls/OrbitControls.js";
import { latticeVectors, momentumTransferForScan } from "./xrd.js?v=20260622-2";

const DEG_TO_RAD = Math.PI / 180;

export class GeometryViewer {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#f7f8fb");
    this.content = new THREE.Group();
    this.scene.add(this.content);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 1000);
    this.camera.position.set(6, 5, 7);
    this.camera.up.set(0, 1, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.append(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight("#ffffff", "#d9dde5", 2.4));
    const keyLight = new THREE.DirectionalLight("#ffffff", 2);
    keyLight.position.set(5, 7, 6);
    this.scene.add(keyLight);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.animate();
  }

  update(state, peaks, options = {}) {
    this.resize();
    this.content.clear();

    const representativePeak = options.representativePeak ?? peaks.find((peak) => peak.relativeIntensity > 20) ?? peaks[0];
    const fallbackAngle = ((state.twoThetaMin ?? 10) + (state.twoThetaMax ?? 90)) / 2;
    const scanValue = options.scanValue ?? representativePeak?.twoTheta ?? fallbackAngle;
    const detectorTwoTheta = representativePeak?.detectorTwoTheta ?? state.detectorTwoTheta ?? scanValue;
    const twoTheta = state.scan === "rocking-curve" ? detectorTwoTheta : scanValue;
    const omega = state.scan === "rocking-curve" ? scanValue : state.omega ?? 0;
    const theta = state.scan === "phi-2theta-chi" ? (state.theta ?? 0) : twoTheta / 2;
    const animatedPhi = state.scan === "phi-2theta-chi"
      ? scanValue / 2
      : null;
    const scale = 2.2;

    this.addReferencePlane(scale);
    this.addDetectorArc(scale, state);
    if (state.mode === "powder") {
      this.addPowderAverageSphere();
    } else {
      this.addCrystalCell(state, {
        phi: animatedPhi,
        label: Number.isFinite(animatedPhi) ? `phi ${animatedPhi.toFixed(1)} deg` : "unit cell"
      });
    }

    const { incidentDirection, scatteredDirection } = beamDirections(state, theta, twoTheta, omega);
    this.addBeam(incidentDirection.map((value) => -value * scale), [0, 0, 0], "#d45a3a", "incident");
    this.addBeam([0, 0, 0], scatteredDirection.map((value) => value * scale), "#2f5fa8", "scattered");
    this.addQVector(state, { twoTheta, omega, theta, scale, incidentDirection, scatteredDirection });
    this.addDetector(scatteredDirection.map((value) => value * scale), twoTheta);
    this.addLabAxes({
      origin: [-1.5, -0.8, -0.95],
      length: 0.72,
      labelScale: 0.24
    });

    if (state.scan === "rocking-curve") {
      this.addText(`omega ${omega.toFixed(1)} deg`, labToThree([0.2, 0, 0.55]), "#263140", 0.28);
    }
    document.body.dataset.geometrySampleOrientation = orientationDatasetValue(state.orientation);
    document.body.dataset.geometrySampleAngle = String(state.orientation.pitch);
    document.body.dataset.geometryDetectorAzimuth = state.scan === "phi-2theta-chi" ? String(twoTheta) : String(twoTheta);
    document.body.dataset.geometrySamplePhi = Number.isFinite(animatedPhi) ? String(animatedPhi) : "";
    this.renderer.render(this.scene, this.camera);
  }

  addLabAxes({ origin = [0, 0, 0], length = 1, labelScale = 0.32 } = {}) {
    const axes = [
      { direction: [1, 0, 0], color: "#c84a31", label: "x" },
      { direction: [0, 1, 0], color: "#2e766f", label: "y" },
      { direction: [0, 0, 1], color: "#2f5fa8", label: "z" }
    ];
    const originVector = labToThree(origin);
    for (const axis of axes) {
      this.addSolidArrow({
        from: originVector.clone(),
        direction: labToThree(axis.direction).normalize(),
        length,
        color: axis.color,
        headLength: 0.19,
        headRadius: 0.09,
        shaftRadius: 0.032
      });
      this.addText(
        axis.label,
        labToThree(addLab(origin, axis.direction.map((value) => value * (length + 0.16)))),
        axis.color,
        labelScale
      );
    }
    this.addText("lab", labToThree(addLab(origin, [-0.12, 0.1, -0.16])), "#4c5668", 0.2);
  }

  addReferencePlane(scale) {
    const points = [];
    for (let i = 0; i <= 96; i += 1) {
      const angle = (i / 96) * Math.PI * 2;
      points.push(labToThree([Math.cos(angle) * scale, 0, Math.sin(angle) * scale]));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.content.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: "#c4ccd9" })));
  }

  addDetectorArc(scale, state) {
    const points = [];
    if (state.scan === "phi-2theta-chi") {
      const theta = (state.theta ?? 0) * DEG_TO_RAD;
      for (let angle = -180; angle <= 180; angle += 3) {
        points.push(labToThree([
          Math.cos(theta) * Math.cos(angle * DEG_TO_RAD) * scale,
          Math.cos(theta) * Math.sin(angle * DEG_TO_RAD) * scale,
          Math.sin(theta) * scale
        ]));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      this.content.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: "#9aa4b2" })));
      return;
    }

    if (state.scan === "rocking-curve") {
      for (let omega = state.twoThetaMin ?? -20; omega <= (state.twoThetaMax ?? 20); omega += 2) {
        const angle = (state.detectorTwoTheta ?? 0) - omega;
        points.push(labToThree([Math.cos(angle * DEG_TO_RAD) * scale, 0, Math.sin(angle * DEG_TO_RAD) * scale]));
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      this.content.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: "#9aa4b2" })));
      return;
    }

    const omega = state.scan === "omega-2theta" ? state.omega ?? 0 : 0;
    const min = isThetaTwoThetaGeometry(state) ? -80 : (state.twoThetaMin ?? 0) - omega;
    const max = isThetaTwoThetaGeometry(state) ? 80 : (state.twoThetaMax ?? 120) - omega;
    for (let angle = min; angle <= max; angle += 2) {
      points.push(labToThree([Math.cos(angle * DEG_TO_RAD) * scale, 0, Math.sin(angle * DEG_TO_RAD) * scale]));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.content.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: "#9aa4b2" })));
  }

  addCrystalCell(state, options = {}) {
    const vectors = latticeVectors(state.cell);
    const corners = cellCorners(vectors);
    const center = corners.reduce((sum, corner) => addLab(sum, corner), [0, 0, 0]).map((value) => value / corners.length);
    const maxRadius = Math.max(...corners.map((corner) => lengthLab(subtractLab(corner, center))), 1);
    const displayScale = 0.95 / maxRadius;
    const displayCorners = corners.map((corner) => {
      const centered = scaleLab(subtractLab(corner, center), displayScale);
      const oriented = rotateLabVector(centered, state.orientation);
      return labToThree(Number.isFinite(options.phi) ? rotateLabAroundZ(oriented, options.phi) : oriented);
    });

    const faces = [
      [0, 1, 4, 2],
      [0, 1, 5, 3],
      [0, 2, 6, 3],
      [7, 4, 1, 5],
      [7, 4, 2, 6],
      [7, 5, 3, 6]
    ];
    const positions = [];
    const indices = [];
    for (const face of faces) {
      const start = positions.length / 3;
      for (const index of face) positions.push(...displayCorners[index].toArray());
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    this.content.add(new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: options.color ?? "#263140",
        roughness: 0.5,
        metalness: 0.05,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: options.opacity ?? 0.34,
        depthWrite: !Number.isFinite(options.phi)
      })
    ));

    const edgePositions = [];
    for (const [from, to] of [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]]) {
      edgePositions.push(...displayCorners[from].toArray(), ...displayCorners[to].toArray());
    }
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(edgePositions, 3));
    this.content.add(new THREE.LineSegments(edgeGeometry, new THREE.LineBasicMaterial({
      color: options.edgeColor ?? "#263140",
      transparent: true,
      opacity: options.edgeOpacity ?? 1
    })));

    this.addText(options.label ?? "unit cell", labToThree([0, -1.05, Number.isFinite(options.phi) ? -0.48 : -0.25]), options.edgeColor ?? "#263140", 0.28);
  }

  addPowderAverageSphere() {
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 48, 28),
      new THREE.MeshStandardMaterial({
        color: "#263140",
        roughness: 0.64,
        metalness: 0.02,
        transparent: true,
        opacity: 0.32
      })
    );
    this.content.add(sphere);

    const equator = new THREE.BufferGeometry().setFromPoints(circlePoints(0.8, "xz"));
    this.content.add(new THREE.Line(equator, new THREE.LineBasicMaterial({ color: "#263140" })));
    const meridian = new THREE.BufferGeometry().setFromPoints(circlePoints(0.8, "zy"));
    this.content.add(new THREE.Line(meridian, new THREE.LineBasicMaterial({ color: "#667085" })));
    this.addText("powder average", labToThree([0, -1.05, -0.25]), "#263140", 0.28);
  }

  addBeam(fromLab, toLab, color, label) {
    const from = labToThree(fromLab);
    const to = labToThree(toLab);
    const direction = to.clone().sub(from);
    const length = direction.length();
    if (length <= 0) return;
    this.addSolidArrow({
      from,
      direction: direction.clone().normalize(),
      length,
      color,
      headLength: 0.28,
      headRadius: 0.12,
      shaftRadius: 0.04
    });
    const labelPosition = label === "scattered"
      ? to.clone().add(new THREE.Vector3(0.12, 0.18, 0))
      : from.clone().lerp(to, 0.35).add(new THREE.Vector3(0, 0.16, 0));
    this.addText(label, labelPosition, color, 0.24);
  }

  addDetector(positionLab, twoTheta) {
    const position = labToThree(positionLab);
    const detector = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 24, 16),
      new THREE.MeshStandardMaterial({ color: "#2f5fa8", roughness: 0.35 })
    );
    detector.position.copy(position);
    this.content.add(detector);
  }

  addQVector(state, { twoTheta, omega, theta, scale, incidentDirection, scatteredDirection }) {
    const q = momentumTransferForScan({
      scan: state.scan,
      twoTheta,
      wavelength: state.wavelength,
      omega,
      theta
    });
    const qVector = [q.qx, q.qy, q.qz];
    const qMagnitude = lengthLab(qVector);
    if (qMagnitude < 1e-10) return;

    const sourceBranch = scaleLab(incidentDirection, -1);
    const bisectorVector = addLab(sourceBranch, scatteredDirection);
    const bisectorLength = lengthLab(bisectorVector);
    const direction = bisectorLength > 1e-10
      ? labToThree(scaleLab(bisectorVector, 1 / bisectorLength)).normalize()
      : labToThree(scaleLab(qVector, 1 / qMagnitude)).normalize();
    const normalizedMagnitude = Math.max(0, Math.min(1, (qMagnitude * state.wavelength) / 2));
    const displayLength = Math.max(0.08, normalizedMagnitude * scale * 1.08);
    this.addSolidArrow({
      from: new THREE.Vector3(0, 0, 0),
      direction,
      length: displayLength,
      color: "#7f56d9",
      headLength: 0.22,
      headRadius: 0.1,
      shaftRadius: 0.03
    });

    const worldUp = new THREE.Vector3(0, 1, 0);
    let labelOffset = new THREE.Vector3().crossVectors(direction, worldUp);
    if (labelOffset.lengthSq() < 1e-4) {
      labelOffset = new THREE.Vector3().crossVectors(direction, new THREE.Vector3(1, 0, 0));
    }
    labelOffset.normalize().multiplyScalar(0.18);
    const labelPosition = direction.clone().multiplyScalar(displayLength + 0.14).add(labelOffset);
    this.addText("Q", labelPosition, "#7f56d9", 0.22);
  }

  addText(text, position, color, scale) {
    const label = makeLabel(text, color);
    label.position.copy(position);
    label.scale.set(label.userData.aspect * scale, scale, 1);
    this.content.add(label);
  }

  addSolidArrow({ from, direction, length, color, headLength, headRadius, shaftRadius }) {
    const safeHeadLength = Math.min(headLength, Math.max(length * 0.45, 0.001));
    const shaftLength = Math.max(length - safeHeadLength, 0.001);
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.35,
      metalness: 0.04
    });

    const group = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLength, 18),
      material
    );
    shaft.position.y = shaftLength / 2;
    group.add(shaft);

    const head = new THREE.Mesh(
      new THREE.ConeGeometry(headRadius, safeHeadLength, 20),
      material
    );
    head.position.y = shaftLength + safeHeadLength / 2;
    group.add(head);

    const quaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.clone().normalize()
    );
    group.quaternion.copy(quaternion);
    group.position.copy(from);
    this.content.add(group);
  }

  resize() {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  animate() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(() => this.animate());
  }
}

function beamDirections(state, theta, twoTheta, omegaOverride = null) {
  if (state.scan === "phi-2theta-chi") {
    const omega = (state.omega ?? 0) * DEG_TO_RAD;
    const detectorTheta = (state.theta ?? 0) * DEG_TO_RAD;
    const thetaChi = twoTheta * DEG_TO_RAD;
    return {
      incidentDirection: [Math.cos(omega), 0, -Math.sin(omega)],
      scatteredDirection: [
        Math.cos(detectorTheta) * Math.cos(thetaChi),
        Math.cos(detectorTheta) * Math.sin(thetaChi),
        Math.sin(detectorTheta)
      ]
    };
  }
  if (state.scan === "rocking-curve") {
    const omega = (omegaOverride ?? 0) * DEG_TO_RAD;
    const angle = twoTheta * DEG_TO_RAD;
    return {
      incidentDirection: [Math.cos(omega), 0, -Math.sin(omega)],
      scatteredDirection: [Math.cos(angle - omega), 0, Math.sin(angle - omega)]
    };
  }
  if (isThetaTwoThetaGeometry(state)) {
    return {
      incidentDirection: [Math.cos(theta * DEG_TO_RAD), 0, -Math.sin(theta * DEG_TO_RAD)],
      scatteredDirection: [Math.cos(theta * DEG_TO_RAD), 0, Math.sin(theta * DEG_TO_RAD)]
    };
  }
  if (state.scan === "omega-2theta") {
    const omega = (state.omega ?? 0) * DEG_TO_RAD;
    const angle = twoTheta * DEG_TO_RAD;
    return {
      incidentDirection: [Math.cos(omega), 0, -Math.sin(omega)],
      scatteredDirection: [Math.cos(angle - omega), 0, Math.sin(angle - omega)]
    };
  }
  return {
    incidentDirection: [1, 0, 0],
    scatteredDirection: [Math.cos(twoTheta * DEG_TO_RAD), 0, Math.sin(twoTheta * DEG_TO_RAD)]
  };
}

function isThetaTwoThetaGeometry(state) {
  if (state.mode === "single-crystal-theta-2theta") return true;
  return !["omega-2theta", "rocking-curve"].includes(state.scan);
}

function circlePoints(radius, plane) {
  const points = [];
  for (let i = 0; i <= 96; i += 1) {
    const angle = (i / 96) * Math.PI * 2;
    if (plane === "xz") points.push(labToThree([Math.cos(angle) * radius, 0, Math.sin(angle) * radius]));
    else points.push(labToThree([0, Math.cos(angle) * radius, Math.sin(angle) * radius]));
  }
  return points;
}

function cellCorners(vectors) {
  return [
    [0, 0, 0],
    vectors[0],
    vectors[1],
    vectors[2],
    addLab(vectors[0], vectors[1]),
    addLab(vectors[0], vectors[2]),
    addLab(vectors[1], vectors[2]),
    addLab(addLab(vectors[0], vectors[1]), vectors[2])
  ];
}

function rotateLabVector(point, orientation = {}) {
  const roll = (orientation.roll ?? 0) * DEG_TO_RAD;
  const pitch = (orientation.pitch ?? 0) * DEG_TO_RAD;
  const yaw = (orientation.yaw ?? 0) * DEG_TO_RAD;
  const [x, y, z] = point;
  const rolled = [
    x,
    y * Math.cos(roll) - z * Math.sin(roll),
    y * Math.sin(roll) + z * Math.cos(roll)
  ];
  const pitched = [
    rolled[0] * Math.cos(pitch) + rolled[2] * Math.sin(pitch),
    rolled[1],
    -rolled[0] * Math.sin(pitch) + rolled[2] * Math.cos(pitch)
  ];
  return [
    pitched[0] * Math.cos(yaw) - pitched[1] * Math.sin(yaw),
    pitched[0] * Math.sin(yaw) + pitched[1] * Math.cos(yaw),
    pitched[2]
  ];
}

function rotateLabAroundZ(point, angleDegrees) {
  const angle = angleDegrees * DEG_TO_RAD;
  return [
    point[0] * Math.cos(angle) - point[1] * Math.sin(angle),
    point[0] * Math.sin(angle) + point[1] * Math.cos(angle),
    point[2]
  ];
}

function addLab(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function subtractLab(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scaleLab(vector, scalar) {
  return [vector[0] * scalar, vector[1] * scalar, vector[2] * scalar];
}

function lengthLab(vector) {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

function orientationDatasetValue(orientation = {}) {
  return [orientation.roll ?? 0, orientation.pitch ?? 0, orientation.yaw ?? 0].join(",");
}

function labToThree(vector) {
  return new THREE.Vector3(vector[0], vector[2], vector[1]);
}

function makeLabel(text, color) {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const logicalWidth = Math.max(360, text.length * 42);
  const logicalHeight = 112;
  const canvas = document.createElement("canvas");
  canvas.width = logicalWidth * pixelRatio;
  canvas.height = logicalHeight * pixelRatio;
  canvas.style.width = `${logicalWidth}px`;
  canvas.style.height = `${logicalHeight}px`;
  const ctx = canvas.getContext("2d");
  ctx.scale(pixelRatio, pixelRatio);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);
  ctx.fillStyle = color;
  ctx.font = "750 62px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, logicalWidth / 2, logicalHeight / 2 - 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }));
  sprite.userData.aspect = logicalWidth / logicalHeight;
  return sprite;
}
