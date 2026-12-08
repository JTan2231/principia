import type { AshtrayChange, AshtrayChangeKind, AshtrayDraft } from "#src/shared/ashtray";
import type { JsonValue } from "./generated/serde_json/JsonValue";
import { createHash } from "node:crypto";
import { hasText } from "#src/shared/text";

const FIRST_ENTRY_ID = 1;
const kinds: AshtrayChangeKind[] = ["addition", "modification", "removal"];
const RECORD_NAME_PREFIX_LENGTH = 37;
const THREAD_DIGEST_LENGTH = 16;
const CELL_PAIR_LENGTH = 2;
const JSON_INDENT = 2;
// Ashtray serializes these fields in declaration order. Saved draft retries compare the same bytes.
const draftFields = [
  "name",
  "systems",
  "layers",
  "changes",
  "next_change_id",
  "id",
  "pair",
  "kind",
  "layer",
  "text",
  "references",
];
const namePattern = "^[a-z0-9][a-z0-9_-]{0,63}$";
const nameSchema = { pattern: namePattern, type: "string" };
const nameRegex = new RegExp(namePattern, "u");
const lineControl = /[\p{Cc}\u2028\u2029]/u;

const proposalSchema = {
  additionalProperties: false,
  properties: {
    changes: {
      items: {
        additionalProperties: false,
        properties: {
          kind: { enum: kinds, type: "string" },
          layer: nameSchema,
          pair: { items: nameSchema, maxItems: 2, minItems: 2, type: "array" },
          references: { type: "string" },
          text: { minLength: 1, type: "string" },
        },
        required: ["pair", "kind", "layer", "text", "references"],
        type: "object",
      },
      type: "array",
    },
    layers: { items: nameSchema, minItems: 1, type: "array" },
    name: nameSchema,
    systems: { items: nameSchema, type: "array" },
  },
  required: ["name", "systems", "layers", "changes"],
  type: "object",
} satisfies JsonValue;

const ashtrayOutputSchema = (guidelines?: string | null): JsonValue => {
  if (!hasText(guidelines?.trim())) {
    return proposalSchema;
  }
  return {
    ...proposalSchema,
    description: `Follow these user guidelines when drafting within the schema requirements.\n\n${guidelines}`,
  };
};

class AshtrayOutputError extends Error {
  public override readonly name = "AshtrayOutputError";
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isName = (value: unknown): value is string => typeof value === "string" && nameRegex.test(value);

const isNameList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((name: unknown) => isName(name));

const isKind = (value: unknown): value is AshtrayChangeKind => kinds.some((kind) => kind === value);

const parseJson = (text: string, kind: "draft" | "observation"): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new AshtrayOutputError(`Codex did not return Ashtray ${kind} JSON.`);
  }
};
const threadDigest = (threadId: string): string =>
  createHash("sha256").update(threadId).digest("hex").slice(0, THREAD_DIGEST_LENGTH);

const recordName = (name: string, key: string): string =>
  `principia-${name.slice(0, RECORD_NAME_PREFIX_LENGTH)}-${threadDigest(key)}`;

const draftNameUsesThread = (name: string, threadId: string): boolean => name.endsWith(`-${threadDigest(threadId)}`);

const parseDraft = (text: string, threadId: string): AshtrayDraft => {
  const value = parseJson(text, "draft");
  if (
    !isObject(value) ||
    !isName(value.name) ||
    !isNameList(value.systems) ||
    !isNameList(value.layers) ||
    value.layers.length === 0 ||
    !Array.isArray(value.changes)
  ) {
    throw new AshtrayOutputError("Codex returned an invalid Ashtray draft.");
  }

  const systems = [...new Set(value.systems)].toSorted();
  const layers = [...new Set(value.layers)];
  const changes = value.changes.map((change: unknown, index): AshtrayChange => {
    if (
      !isObject(change) ||
      !isNameList(change.pair) ||
      change.pair.length !== CELL_PAIR_LENGTH ||
      !change.pair.every((system) => systems.includes(system)) ||
      !isKind(change.kind) ||
      typeof change.layer !== "string" ||
      !layers.includes(change.layer) ||
      typeof change.text !== "string" ||
      !/[^\p{White_Space}]/u.test(change.text) ||
      lineControl.test(change.text) ||
      typeof change.references !== "string" ||
      lineControl.test(change.references.replaceAll("\n", ""))
    ) {
      throw new AshtrayOutputError(`Codex returned an invalid Ashtray change at position ${index + FIRST_ENTRY_ID}.`);
    }
    const [first, second] = change.pair.toSorted();
    return {
      id: index + FIRST_ENTRY_ID,
      kind: change.kind,
      layer: change.layer,
      pair: [first, second],
      references: change.references,
      text: change.text,
    };
  });
  const name = recordName(value.name, threadId);
  return { changes, layers, name, systems };
};

export {
  AshtrayOutputError, CELL_PAIR_LENGTH, FIRST_ENTRY_ID, JSON_INDENT, ashtrayOutputSchema, draftFields, draftNameUsesThread,
  isName, isNameList, isObject, lineControl, nameSchema, parseDraft, parseJson, recordName,
};
