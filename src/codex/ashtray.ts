import type { DeepReadonly } from "#src/shared/readonly";
import type { AshtrayChange, AshtrayChangeKind, AshtrayDraft } from "#src/shared/ashtray";
import { createHash, randomUUID } from "node:crypto";
import pathTools from "node:path";
import { lstat, readFile } from "node:fs/promises";
import type { AshtrayChat } from "#src/shared/rpc";
import type { JsonValue } from "./generated/serde_json/JsonValue";
import type { ThreadItem } from "./generated/v2/ThreadItem";
import { hasText } from "#src/shared/text";
import { homedir } from "node:os";
import { isDefined } from "#src/shared/optional";

type AgentMessage = Extract<ThreadItem, { type: "agentMessage" }>;
interface AshtrayStorage {
  readonly read: (threadId: string) => Promise<AshtrayChat | null>;
  readonly write: (threadId: string, value: DeepReadonly<AshtrayChat>) => Promise<void>;
  readonly remove?: (threadId: string) => Promise<void>;
  readonly saveDraft?: (threadId: string, text: string) => Promise<AshtrayDraft>;
}

const kinds: AshtrayChangeKind[] = ["addition", "modification", "removal"];
const DRAFT_NAME_PREFIX_LENGTH = 37;
const THREAD_DIGEST_LENGTH = 16;
const CELL_PAIR_LENGTH = 2;
const JSON_INDENT = 2;
const namePattern = "^[a-z0-9][a-z0-9_-]{0,63}$";
const nameSchema = { pattern: namePattern, type: "string" };
const nameRegex = new RegExp(namePattern, "u");
const lineControl = /[\p{Cc}\u2028\u2029]/u;

const ashtrayDeveloperInstructions = `When drafting with the Ashtray proposal schema, put the complete proposal for the user's request in the final response.
Choose a short, descriptive draft name. Use one or more layers to group related changes.
Each change must use systems and a layer declared in the draft. Repeat the system for a change within one system.
Give each change a concrete, single-line objective. Put relevant file paths or interface locations on separate lines in references.
Use an empty string if there are no references.
When the user approves the saved Ashtray draft for implementation, implement it with the available access and report progress and results in plain language.`;

const ashtrayImplementationInstructions =
  "The drafting instructions apply to the earlier proposal. Implement the approved Ashtray draft with the available access and report progress and results in plain language.";

const ashtrayManagedImplementationInstructions =
  "Implement the approved Ashtray draft in the development worktree set as this turn's working directory. " +
  "Use this worktree for all edits. Commit the changes and leave the worktree clean and in place. " +
  "Report the commit or any blocker in plain language, then end the turn. " +
  "Principia submits the selected CI workflow after the turn and handles deployment and worktree cleanup.";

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
  typeof value === "object" && value !== null && !Array.isArray(value)
;

const isName = (value: unknown): value is string => 
  typeof value === "string" && nameRegex.test(value)
;

const isNameList = (value: unknown): value is string[] => 
  Array.isArray(value) && value.every((name: unknown) => isName(name))
;

const isKind = (value: unknown): value is AshtrayChangeKind => 
  kinds.some((kind) => kind === value)
;

const parseDraft = (text: string, threadId: string): AshtrayDraft => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AshtrayOutputError("Codex did not return Ashtray draft JSON.");
  }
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
      throw new AshtrayOutputError(`Codex returned an invalid Ashtray change at position ${index + 1}.`);
    }
    const [first, second] = change.pair.toSorted();
    return {
      id: index + 1,
      kind: change.kind,
      layer: change.layer,
      pair: [first, second],
      references: change.references,
      text: change.text,
    };
  });
  const suffix = createHash("sha256").update(threadId).digest("hex").slice(0, THREAD_DIGEST_LENGTH);
  const name = `principia-${value.name.slice(0, DRAFT_NAME_PREFIX_LENGTH)}-${suffix}`;
  return { changes, layers, name, systems };
};

const finalDraftText = (items: Readonly<Iterable<ThreadItem>>): string | undefined => {
  let latest: AgentMessage | undefined;
  let final: AgentMessage | undefined;
  for (const item of items) {
    if (item.type !== "agentMessage") {
      continue;
    }
    latest = item;
    if (item.phase === "final_answer") {
      final = item;
    }
  }
  // If an older provider omits the message phase, only the last assistant item can serve as the final answer.
  const phase = latest?.phase;
  return final?.text ?? (phase === null || !isDefined(phase) ? latest?.text : undefined);
};

const runAshtray = async (binary: string, args: readonly string[], input?: string): Promise<void> => {
  const child = Bun.spawn([binary, "draft", ...args], {
    stderr: "pipe",
    stdin: isDefined(input) ? new Blob([input]) : "ignore",
    stdout: "ignore",
  });
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (exitCode !== 0) {
    throw new Error(stderr.trim() || `Ashtray exited with status ${exitCode}.`);
  }
};

const saveAshtrayDraft = async (threadId: string, text: string): Promise<AshtrayDraft> => {
  const draft = parseDraft(text, threadId);
  const json = `${JSON.stringify(
    {
      changes: draft.changes,
      layers: draft.layers,
      next_change_id: draft.changes.length + 1,
      systems: draft.systems,
    },
    null,
    JSON_INDENT,
  )}\n`;
  const home = homedir();
  const destination = pathTools.join(home, ".ashtray", `${draft.name}.json`);

  async function alreadySaved(): Promise<boolean> {
    const existing = await lstat(destination).catch((error: unknown) => {
      if (isObject(error) && error.code === "ENOENT") {
        return null;
      }
      throw error;
    });
    if (!existing) {
      return false;
    }
    if (existing.isFile() && (await readFile(destination, "utf8")) === json) {
      return true;
    }
    throw new Error(`The Ashtray draft ${draft.name} already exists with different content.`);
  }

  if (await alreadySaved()) {
    return draft;
  }
  const path = [Bun.env.PATH, pathTools.join(home, ".local", "bin"), pathTools.join(home, ".cargo", "bin")].filter(Boolean).join(pathTools.delimiter);
  const binary = Bun.which("ashtray", { PATH: path });
  if (!hasText(binary)) {
    throw new Error("Install Ashtray to save this draft, then retry.");
  }

  // Ashtray's rename claims an unused destination while holding its store lock.
  const staging = `principia-pending-${randomUUID()}`;
  await runAshtray(binary, ["set", staging, "--json", "-"], json);
  try {
    await runAshtray(binary, ["rename", staging, draft.name]);
  } catch (error) {
    await runAshtray(binary, ["delete", staging]).catch(() => {
      // Cleanup is best effort. Preserve the rename error if there is no saved draft.
    });
    if (!(await alreadySaved())) {
      throw error;
    }
  }
  return draft;
};

const ashtrayApprovalPrompt = (original: string, draft: DeepReadonly<AshtrayDraft>, comments?: string, managedCi = false): string => {
  const prompt = [
    managedCi ? ashtrayManagedImplementationInstructions : "Implement the approved Ashtray draft.",
    "## Original request",
    original,
    "## Approved Ashtray draft",
    JSON.stringify(draft, null, JSON_INDENT),
  ];
  if (hasText(comments?.trim())) {
    prompt.push("## Approval comments", comments);
  }
  return prompt.join("\n\n");
};

const completeAshtrayDraft = async (
  storage: AshtrayStorage,
  threadId: string,
  attempt: DeepReadonly<AshtrayChat>,
  output: string | undefined,
  retry: boolean,
): Promise<AshtrayChat> => {
  const result = { clientId: attempt.clientId, draft: null, permissions: attempt.permissions };
  try {
    const current = await storage.read(threadId);
    if (!current || current.clientId !== attempt.clientId || current.draft || (hasText(current.error) && !retry)) {
      return current ?? { ...result, error: "Could not find the Ashtray drafting chat." };
    }
    if (!hasText(output?.trim())) {
      throw new AshtrayOutputError("Codex did not return an Ashtray draft.");
    }
    const draft = await (storage.saveDraft ? storage.saveDraft(threadId, output) : saveAshtrayDraft(threadId, output));
    const completed = { ...result, draft };
    await storage.write(threadId, completed);
    return completed;
  } catch (error) {
    const failed = {
      ...result,
      canRetrySave: !(error instanceof AshtrayOutputError),
      error: error instanceof Error ? error.message : "Codex could not complete the operation.",
    };
    await storage.write(threadId, failed).catch(() => {
      // Return the save failure to the caller even if it cannot be stored.
    });
    return failed;
  }
};

export {
  type AgentMessage,
  AshtrayOutputError,
  type AshtrayStorage,
  ashtrayApprovalPrompt,
  ashtrayDeveloperInstructions,
  ashtrayImplementationInstructions,
  ashtrayManagedImplementationInstructions,
  ashtrayOutputSchema,
  completeAshtrayDraft,
  finalDraftText,
  saveAshtrayDraft,
};
