const IDENTITY_MATRIX = Object.freeze([
  Object.freeze([1, 0, 0]),
  Object.freeze([0, 1, 0]),
  Object.freeze([0, 0, 1])
]);

const INVERSION = Object.freeze([
  Object.freeze([-1, 0, 0]),
  Object.freeze([0, -1, 0]),
  Object.freeze([0, 0, -1])
]);

const ROTATION_2_X = Object.freeze([
  Object.freeze([1, 0, 0]),
  Object.freeze([0, -1, 0]),
  Object.freeze([0, 0, -1])
]);

const ROTATION_2_Y = Object.freeze([
  Object.freeze([-1, 0, 0]),
  Object.freeze([0, 1, 0]),
  Object.freeze([0, 0, -1])
]);

const ROTATION_4_Z = Object.freeze([
  Object.freeze([0, -1, 0]),
  Object.freeze([1, 0, 0]),
  Object.freeze([0, 0, 1])
]);

const MIRROR_X = Object.freeze([
  Object.freeze([-1, 0, 0]),
  Object.freeze([0, 1, 0]),
  Object.freeze([0, 0, 1])
]);

const MIRROR_Y = Object.freeze([
  Object.freeze([1, 0, 0]),
  Object.freeze([0, -1, 0]),
  Object.freeze([0, 0, 1])
]);

const MIRROR_Z = Object.freeze([
  Object.freeze([1, 0, 0]),
  Object.freeze([0, 1, 0]),
  Object.freeze([0, 0, -1])
]);

const POINT_GROUPS = Object.freeze({
  "1": [operation()],
  "-1": affineClosure([operation({ matrix: INVERSION })]),
  "2": affineClosure([operation({ matrix: ROTATION_2_Y })]),
  "m": affineClosure([operation({ matrix: MIRROR_Y })]),
  "2/m": affineClosure([operation({ matrix: ROTATION_2_Y }), operation({ matrix: MIRROR_Y })]),
  "222": affineClosure([operation({ matrix: ROTATION_2_X }), operation({ matrix: ROTATION_2_Y })]),
  "mmm": affineClosure([operation({ matrix: MIRROR_X }), operation({ matrix: MIRROR_Y }), operation({ matrix: MIRROR_Z })]),
  "4": affineClosure([operation({ matrix: ROTATION_4_Z })]),
  "4/m": affineClosure([operation({ matrix: ROTATION_4_Z }), operation({ matrix: INVERSION })]),
  "4mm": affineClosure([operation({ matrix: ROTATION_4_Z }), operation({ matrix: MIRROR_X })]),
  "4/mmm": affineClosure([operation({ matrix: ROTATION_4_Z }), operation({ matrix: MIRROR_X }), operation({ matrix: MIRROR_Z })]),
  "m-3m": cubicPointOperations()
});

const FACE_CENTERED_TRANSLATIONS = Object.freeze([
  Object.freeze([0, 0, 0]),
  Object.freeze([0, 0.5, 0.5]),
  Object.freeze([0.5, 0, 0.5]),
  Object.freeze([0.5, 0.5, 0])
]);

const CENTERINGS = Object.freeze({
  P: [[0, 0, 0]],
  C: [[0, 0, 0], [0.5, 0.5, 0]],
  I: [[0, 0, 0], [0.5, 0.5, 0.5]],
  F: FACE_CENTERED_TRANSLATIONS,
  D: diamondTranslations()
});

const SPACE_GROUP_DEFINITIONS = [
  symmorphic({ number: 1, name: "P1", crystalSystem: "Triclinic", centering: "P", pointGroup: "1", aliases: ["P 1"] }),
  symmorphic({ number: 2, name: "P-1", crystalSystem: "Triclinic", centering: "P", pointGroup: "-1", aliases: ["P -1"] }),

  symmorphic({ number: 3, name: "P2", crystalSystem: "Monoclinic", centering: "P", pointGroup: "2", aliases: ["P 1 2 1", "P 2"] }),
  generated({
    number: 4,
    name: "P21",
    crystalSystem: "Monoclinic",
    aliases: ["P 1 21 1", "P 21"],
    generators: [operation({ matrix: ROTATION_2_Y, translation: [0, 0.5, 0] })]
  }),
  symmorphic({ number: 5, name: "C2", crystalSystem: "Monoclinic", centering: "C", pointGroup: "2", aliases: ["C 1 2 1", "C 2"] }),
  symmorphic({ number: 6, name: "Pm", crystalSystem: "Monoclinic", centering: "P", pointGroup: "m", aliases: ["P 1 m 1", "P m"] }),
  generated({
    number: 7,
    name: "Pc",
    crystalSystem: "Monoclinic",
    aliases: ["P 1 c 1", "P c"],
    generators: [operation({ matrix: MIRROR_Y, translation: [0, 0, 0.5] })]
  }),
  symmorphic({ number: 8, name: "Cm", crystalSystem: "Monoclinic", centering: "C", pointGroup: "m", aliases: ["C 1 m 1", "C m"] }),
  generated({
    number: 9,
    name: "Cc",
    crystalSystem: "Monoclinic",
    aliases: ["C 1 c 1", "C c"],
    generators: [
      operation({ translation: [0.5, 0.5, 0] }),
      operation({ matrix: MIRROR_Y, translation: [0, 0, 0.5] })
    ]
  }),
  symmorphic({ number: 10, name: "P2/m", crystalSystem: "Monoclinic", centering: "P", pointGroup: "2/m", aliases: ["P 1 2/m 1", "P 2/m"] }),
  generated({
    number: 11,
    name: "P21/m",
    crystalSystem: "Monoclinic",
    aliases: ["P 1 21/m 1", "P 21/m"],
    generators: [
      operation({ matrix: ROTATION_2_Y, translation: [0, 0.5, 0] }),
      operation({ matrix: MIRROR_Y })
    ]
  }),
  symmorphic({ number: 12, name: "C2/m", crystalSystem: "Monoclinic", centering: "C", pointGroup: "2/m", aliases: ["C 1 2/m 1", "C 2/m"] }),
  generated({
    number: 13,
    name: "P2/c",
    crystalSystem: "Monoclinic",
    aliases: ["P 1 2/c 1", "P 2/c"],
    generators: [
      operation({ matrix: ROTATION_2_Y }),
      operation({ matrix: MIRROR_Y, translation: [0, 0, 0.5] })
    ]
  }),
  generated({
    number: 14,
    name: "P21/c",
    crystalSystem: "Monoclinic",
    aliases: ["P 1 21/c 1", "P 21/c", "P 21/n", "P 1 21/n 1"],
    generators: [
      operation({ matrix: ROTATION_2_Y, translation: [0, 0.5, 0] }),
      operation({ matrix: MIRROR_Y, translation: [0, 0, 0.5] })
    ]
  }),
  generated({
    number: 15,
    name: "C2/c",
    crystalSystem: "Monoclinic",
    aliases: ["C 1 2/c 1", "C 2/c"],
    generators: [
      operation({ translation: [0.5, 0.5, 0] }),
      operation({ matrix: ROTATION_2_Y }),
      operation({ matrix: MIRROR_Y, translation: [0, 0, 0.5] })
    ]
  }),

  symmorphic({ number: 16, name: "P222", crystalSystem: "Orthorhombic", centering: "P", pointGroup: "222", aliases: ["P 2 2 2"] }),
  symmorphic({ number: 21, name: "C222", crystalSystem: "Orthorhombic", centering: "C", pointGroup: "222", aliases: ["C 2 2 2"] }),
  symmorphic({ number: 47, name: "Pmmm", crystalSystem: "Orthorhombic", centering: "P", pointGroup: "mmm", aliases: ["P 2/m 2/m 2/m", "P m m m"] }),
  symmorphic({ number: 65, name: "Cmmm", crystalSystem: "Orthorhombic", centering: "C", pointGroup: "mmm", aliases: ["C 2/m 2/m 2/m", "C m m m"] }),
  symmorphic({ number: 69, name: "Fmmm", crystalSystem: "Orthorhombic", centering: "F", pointGroup: "mmm", aliases: ["F 2/m 2/m 2/m", "F m m m"] }),
  symmorphic({ number: 71, name: "Immm", crystalSystem: "Orthorhombic", centering: "I", pointGroup: "mmm", aliases: ["I 2/m 2/m 2/m", "I m m m"] }),

  symmorphic({ number: 75, name: "P4", crystalSystem: "Tetragonal", centering: "P", pointGroup: "4", aliases: ["P 4"] }),
  generated({
    number: 76,
    name: "P41",
    crystalSystem: "Tetragonal",
    aliases: ["P 41"],
    generators: [operation({ matrix: ROTATION_4_Z, translation: [0, 0, 0.25] })]
  }),
  generated({
    number: 77,
    name: "P42",
    crystalSystem: "Tetragonal",
    aliases: ["P 42"],
    generators: [operation({ matrix: ROTATION_4_Z, translation: [0, 0, 0.5] })]
  }),
  generated({
    number: 78,
    name: "P43",
    crystalSystem: "Tetragonal",
    aliases: ["P 43"],
    generators: [operation({ matrix: ROTATION_4_Z, translation: [0, 0, 0.75] })]
  }),
  symmorphic({ number: 79, name: "I4", crystalSystem: "Tetragonal", centering: "I", pointGroup: "4", aliases: ["I 4"] }),
  generated({
    number: 80,
    name: "I41",
    crystalSystem: "Tetragonal",
    aliases: ["I 41"],
    generators: [
      operation({ translation: [0.5, 0.5, 0.5] }),
      operation({ matrix: ROTATION_4_Z, translation: [0, 0, 0.25] })
    ]
  }),
  symmorphic({ number: 83, name: "P4/m", crystalSystem: "Tetragonal", centering: "P", pointGroup: "4/m", aliases: ["P 4/m"] }),
  symmorphic({ number: 87, name: "I4/m", crystalSystem: "Tetragonal", centering: "I", pointGroup: "4/m", aliases: ["I 4/m"] }),
  symmorphic({ number: 99, name: "P4mm", crystalSystem: "Tetragonal", centering: "P", pointGroup: "4mm", aliases: ["P 4 m m"] }),
  symmorphic({ number: 107, name: "I4mm", crystalSystem: "Tetragonal", centering: "I", pointGroup: "4mm", aliases: ["I 4 m m"] }),
  symmorphic({ number: 123, name: "P4/mmm", crystalSystem: "Tetragonal", centering: "P", pointGroup: "4/mmm", aliases: ["P 4/m m m"] }),
  symmorphic({ number: 139, name: "I4/mmm", crystalSystem: "Tetragonal", centering: "I", pointGroup: "4/mmm", aliases: ["I 4/m m m"] }),

  symmorphic({ number: 221, name: "Pm-3m", crystalSystem: "Cubic", centering: "P", pointGroup: "m-3m", aliases: ["P m -3 m"] }),
  symmorphic({ number: 225, name: "Fm-3m", crystalSystem: "Cubic", centering: "F", pointGroup: "m-3m", aliases: ["F m -3 m"] }),
  {
    number: 227,
    name: "Fd-3m",
    crystalSystem: "Cubic",
    aliases: ["F d -3 m"],
    operations: combineOperationsWithTranslations(cubicPointOperations(), CENTERINGS.D)
  },
  symmorphic({ number: 229, name: "Im-3m", crystalSystem: "Cubic", centering: "I", pointGroup: "m-3m", aliases: ["I m -3 m"] })
];

const SPACE_GROUP_INDEX = buildSpaceGroupIndex(SPACE_GROUP_DEFINITIONS);

export const SUPPORTED_SPACE_GROUPS = Object.freeze(
  SPACE_GROUP_DEFINITIONS
    .map(({ number, name, crystalSystem }) => ({ number, name, crystalSystem }))
);

export function spaceGroupDefinition(value) {
  if (!value && value !== 0) return null;
  const normalized = normalizeSpaceGroupKey(value);
  return SPACE_GROUP_INDEX.get(normalized) ?? null;
}

export function supportedSpaceGroupSymbols() {
  return SUPPORTED_SPACE_GROUPS.map((group) => group.name);
}

function symmorphic({ number, name, crystalSystem, centering, pointGroup, aliases = [] }) {
  return {
    number,
    name,
    crystalSystem,
    aliases,
    operations: combinePointGroupWithCentering(pointGroup, centering)
  };
}

function generated({ number, name, crystalSystem, aliases = [], generators = [], centering = "P" }) {
  const centeringGenerators = (CENTERINGS[centering] ?? CENTERINGS.P)
    .filter((translation) => !isZeroVector(translation))
    .map((translation) => operation({ translation }));
  return {
    number,
    name,
    crystalSystem,
    aliases,
    operations: affineClosure([...centeringGenerators, ...generators])
  };
}

function combinePointGroupWithCentering(pointGroupName, centeringName) {
  const pointGroup = POINT_GROUPS[pointGroupName];
  const centeringTranslations = CENTERINGS[centeringName] ?? CENTERINGS.P;
  return combineOperationsWithTranslations(pointGroup, centeringTranslations);
}

function combineOperationsWithTranslations(pointOperations, translations) {
  const operations = [];
  for (const pointOperation of pointOperations) {
    for (const translation of translations) {
      operations.push({
        matrix: pointOperation.matrix.map((row) => [...row]),
        translation: wrapFractionVector(translation)
      });
    }
  }
  return dedupeOperations(operations);
}

function operation({ matrix = IDENTITY_MATRIX, translation = [0, 0, 0] } = {}) {
  return {
    matrix: matrix.map((row) => [...row]),
    translation: wrapFractionVector(translation)
  };
}

function affineClosure(generators) {
  const operations = new Map();
  const queue = [operation()];
  addOperation(operations, queue[0]);

  for (const generator of generators) {
    if (addOperation(operations, generator)) queue.push(generator);
  }

  while (queue.length > 0) {
    const current = queue.shift();
    const existing = [...operations.values()];
    for (const other of existing) {
      const forward = multiplyAffineOperations(current, other);
      if (addOperation(operations, forward)) queue.push(forward);
      const backward = multiplyAffineOperations(other, current);
      if (addOperation(operations, backward)) queue.push(backward);
    }
  }

  return [...operations.values()];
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
          operations.push({
            matrix: [
              basisRow(permutation[0], sx),
              basisRow(permutation[1], sy),
              basisRow(permutation[2], sz)
            ],
            translation: [0, 0, 0]
          });
        }
      }
    }
  }
  return dedupeOperations(operations);
}

function basisRow(index, sign) {
  return [0, 0, 0].map((_, column) => column === index ? sign : 0);
}

function diamondTranslations() {
  const translations = [];
  for (const centering of FACE_CENTERED_TRANSLATIONS) {
    translations.push(centering);
    translations.push(wrapFractionVector(addVectors(centering, [0.25, 0.25, 0.25])));
  }
  return dedupeTranslations(translations);
}

function dedupeTranslations(translations) {
  const unique = new Map();
  for (const translation of translations) {
    unique.set(translationKey(translation), wrapFractionVector(translation));
  }
  return [...unique.values()];
}

function multiplyAffineOperations(left, right) {
  const matrix = multiplyMatrices(right.matrix, left.matrix);
  const rotatedTranslation = multiplyMatrixVector(right.matrix, left.translation);
  return {
    matrix,
    translation: wrapFractionVector(addVectors(rotatedTranslation, right.translation))
  };
}

function multiplyMatrices(left, right) {
  const matrix = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0]
  ];
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      for (let index = 0; index < 3; index += 1) {
        matrix[row][column] += left[row][index] * right[index][column];
      }
    }
  }
  return matrix;
}

function multiplyMatrixVector(matrix, vector) {
  return matrix.map((row) => row[0] * vector[0] + row[1] * vector[1] + row[2] * vector[2]);
}

function addVectors(left, right) {
  return [left[0] + right[0], left[1] + right[1], left[2] + right[2]];
}

function addOperation(index, operationValue) {
  const key = operationKey(operationValue);
  if (index.has(key)) return false;
  index.set(key, {
    matrix: operationValue.matrix.map((row) => [...row]),
    translation: wrapFractionVector(operationValue.translation)
  });
  return true;
}

function dedupeOperations(operations) {
  const unique = new Map();
  for (const operationValue of operations) {
    addOperation(unique, operationValue);
  }
  return [...unique.values()];
}

function operationKey(operationValue) {
  return `${matrixKey(operationValue.matrix)}|${translationKey(operationValue.translation)}`;
}

function matrixKey(matrix) {
  return matrix.flat().join(",");
}

function translationKey(translation) {
  return wrapFractionVector(translation).map((value) => value.toFixed(8)).join(",");
}

function buildSpaceGroupIndex(definitions) {
  const index = new Map();
  for (const definition of definitions) {
    index.set(normalizeSpaceGroupKey(definition.name), definition);
    index.set(String(definition.number), definition);
    for (const alias of definition.aliases) {
      index.set(normalizeSpaceGroupKey(alias), definition);
    }
  }
  return index;
}

function wrapFractionVector(vector) {
  return vector.map(wrapFraction);
}

function wrapFraction(value) {
  const wrapped = value - Math.floor(value);
  return Math.abs(wrapped - 1) < 1e-9 || Math.abs(wrapped) < 1e-9 ? 0 : wrapped;
}

function normalizeSpaceGroupKey(value) {
  return String(value)
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\s+/g, "")
    .replace(/_/g, "")
    .replace(/−/g, "-")
    .toLowerCase();
}

function isZeroVector(vector) {
  return Math.abs(vector[0]) < 1e-9 && Math.abs(vector[1]) < 1e-9 && Math.abs(vector[2]) < 1e-9;
}
