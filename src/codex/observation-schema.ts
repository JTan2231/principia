import type { AshtrayObservation, AshtrayObservationConnection } from "#src/shared/ashtray";
import {
  AshtrayOutputError, CELL_PAIR_LENGTH, FIRST_ENTRY_ID, isName, isNameList, isObject, lineControl, nameSchema, parseJson, recordName,
} from "./ashtray-schema";
import type { JsonValue } from "./generated/serde_json/JsonValue";
import { hasText } from "#src/shared/text";

const observationSchema = {
  additionalProperties: false,
  properties: {
    connections: {
      items: {
        additionalProperties: false,
        properties: {
          description: { minLength: 1, type: "string" },
          layer: nameSchema,
          pair: { items: nameSchema, maxItems: CELL_PAIR_LENGTH, minItems: CELL_PAIR_LENGTH, type: "array" },
        },
        required: ["pair", "layer", "description"],
        type: "object",
      },
      type: "array",
    },
    layers: { items: nameSchema, minItems: 1, type: "array" },
    name: nameSchema,
    systems: { items: nameSchema, type: "array" },
  },
  required: ["name", "systems", "layers", "connections"],
  type: "object",
} satisfies JsonValue;

const ashtrayObservationOutputSchema = (guidelines?: string | null): JsonValue => {
  if (!hasText(guidelines?.trim())) {
    return observationSchema;
  }
  return {
    ...observationSchema,
    description: `Apply these user guidelines where they help document current connections within the observation schema.\n\n${guidelines}`,
  };
};

const readConnection = (
  value: unknown, id: number, { layers, systems }: Readonly<Pick<AshtrayObservation, "systems" | "layers">>,
): AshtrayObservationConnection => {
  if (!isObject(value) || !isNameList(value.pair) || value.pair.length !== CELL_PAIR_LENGTH ||
    !value.pair.every(system => systems.includes(system)) || typeof value.layer !== "string" ||
    !layers.includes(value.layer) || typeof value.description !== "string" || !value.description.isWellFormed() ||
    !/[^\p{White_Space}]/u.test(value.description) || lineControl.test(value.description)) {
    throw new AshtrayOutputError(`Codex returned an invalid Ashtray observation connection at position ${id}.`);
  }
  const [first, second] = value.pair.toSorted();
  return { description: value.description, id, layer: value.layer, pair: [first, second] };
};

const parseObservation = (text: string, threadId: string): AshtrayObservation => {
  const value = parseJson(text, "observation");
  if (!isObject(value) || !isName(value.name) || !isNameList(value.systems) ||
    !isNameList(value.layers) || value.layers.length === 0 || !Array.isArray(value.connections)) {
    throw new AshtrayOutputError("Codex returned an invalid Ashtray observation.");
  }
  const name = recordName(value.name, threadId);
  const systems = [...new Set(value.systems)].toSorted();
  const layers = [...new Set(value.layers)];
  const connections = value.connections.map((connection: unknown, index) =>
    readConnection(connection, index + FIRST_ENTRY_ID, { layers, systems }));
  const title = value.name;
  const matrices = Object.fromEntries(layers.map(layer => [layer, recordName(`${layer}-${title}`, `${threadId}:${layer}`)]));
  return { connections, layers, matrices, name, systems };
};

export { ashtrayObservationOutputSchema, parseObservation };
