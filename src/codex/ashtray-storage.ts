import type { AshtrayDraft, AshtrayObservation } from "#src/shared/ashtray";
import { FIRST_ENTRY_ID, JSON_INDENT, draftFields, parseDraft } from "./ashtray-schema";
import type { DeepReadonly } from "#src/shared/readonly";
import { parseObservation } from "./observation-schema";
import { readRegular } from "#src/filesystem/read";
import { save } from "#ashtray/io/store";

const LAST_CONNECTION = -1;

const saveAshtrayDraft = async (store: string, threadId: string, text: string): Promise<AshtrayDraft> => {
  const draft = parseDraft(text, threadId);
  const json = `${JSON.stringify(
    {
      changes: draft.changes,
      layers: draft.layers,
      next_change_id: draft.changes.length + FIRST_ENTRY_ID,
      systems: draft.systems,
    },
    draftFields,
    JSON_INDENT,
  )}\n`;
  await save(store, { name: draft.name, type: "draft" }, { json, mode: "claim", readExisting: readRegular });
  return draft;
};

const saveAshtrayObservation = async (store: string, threadId: string, text: string): Promise<AshtrayObservation> => {
  const observation: DeepReadonly<AshtrayObservation> = parseObservation(text, threadId);
  for (const [layer, name] of Object.entries(observation.matrices)) {
    const connections = observation.connections.filter(entry => entry.layer === layer).map(({ description, id, pair }) =>
      ({ description, id, pair }));
    const nextId = (connections.at(LAST_CONNECTION)?.id ?? 0) + FIRST_ENTRY_ID;
    const json = `${JSON.stringify({
      connections, next_connection_id: nextId, systems: observation.systems,
    }, ["systems", "connections", "next_connection_id", "id", "pair", "description"], JSON_INDENT)}\n`;
    // oxlint-disable-next-line eslint/no-await-in-loop -- Save each layer before attempting the next layer.
    await save(store, { name, type: "observation" }, { json, mode: "claim", readExisting: readRegular });
  }
  return observation;
};

export { saveAshtrayDraft, saveAshtrayObservation };
