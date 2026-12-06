import { createHash, randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { AshtrayChange, AshtrayChangeKind, AshtrayDraft } from "../shared/ashtray";
import type { AshtrayChat } from "../shared/rpc";
import type { JsonValue } from "./generated/serde_json/JsonValue";
import type { ThreadItem } from "./generated/v2/ThreadItem";

export type AgentMessage = Extract<ThreadItem, { type: "agentMessage" }>;
export type AshtrayStorage = {
  read(threadId: string): Promise<AshtrayChat | null>;
  write(threadId: string, value: AshtrayChat): Promise<void>;
  remove?(threadId: string): Promise<void>;
  saveDraft?(threadId: string, text: string): Promise<AshtrayDraft>;
};

const kinds: AshtrayChangeKind[] = ["addition", "modification", "removal"];
const namePattern = "^[a-z0-9][a-z0-9_-]{0,63}$";
const nameSchema = { type: "string", pattern: namePattern };
const nameRegex = new RegExp(namePattern, "u");
const lineControl = /[\p{Cc}\u2028\u2029]/u;

export const ashtrayDeveloperInstructions = `When drafting with the Ashtray proposal schema, put the complete proposal for the user's request in the final response.
Choose a short, descriptive draft name. Use one or more layers to group related changes.
Each change must use systems and a layer declared in the draft. Repeat the system for a change within one system.
Give each change a concrete, single-line objective. Put relevant file paths or interface locations on separate lines in references.
Use an empty string if there are no references.
When the user approves the saved Ashtray draft for implementation, implement it with the available access and report progress and results in plain language.`;

export const ashtrayImplementationInstructions =
  "The drafting instructions apply to the earlier proposal. Implement the approved Ashtray draft with the available access and report progress and results in plain language.";

export const ashtrayManagedImplementationInstructions =
  "Implement the approved Ashtray draft in the development worktree set as this turn's working directory. " +
  "Use this worktree for all edits. Commit the changes and leave the worktree clean and in place. " +
  "Report the commit or any blocker in plain language, then end the turn. " +
  "Principia submits the selected CI workflow after the turn and handles deployment and worktree cleanup.";

const proposalSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "systems", "layers", "changes"],
  properties: {
    name: nameSchema,
    systems: { type: "array", items: nameSchema },
    layers: { type: "array", items: nameSchema, minItems: 1 },
    changes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["pair", "kind", "layer", "text", "references"],
        properties: {
          pair: { type: "array", items: nameSchema, minItems: 2, maxItems: 2 },
          kind: { type: "string", enum: kinds },
          layer: nameSchema,
          text: { type: "string", minLength: 1 },
          references: { type: "string" },
        },
      },
    },
  },
} satisfies JsonValue;

export function ashtrayOutputSchema(guidelines?: string | null): JsonValue {
  if (!guidelines?.trim()) return proposalSchema;
  return {
    ...proposalSchema,
    description: `Follow these user guidelines when drafting within the schema requirements.\n\n${guidelines}`,
  };
}

export class AshtrayOutputError extends Error {
  override readonly name = "AshtrayOutputError";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isName(value: unknown): value is string {
  return typeof value === "string" && nameRegex.test(value);
}

function isNameList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((name: unknown) => isName(name));
}

function isKind(value: unknown): value is AshtrayChangeKind {
  return kinds.some((kind) => kind === value);
}

function parseDraft(text: string, threadId: string): AshtrayDraft {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AshtrayOutputError("Codex did not return Ashtray draft JSON.");
  }
  if (!isObject(value) || !isName(value.name) || !isNameList(value.systems) ||
      !isNameList(value.layers) || value.layers.length === 0 || !Array.isArray(value.changes)) {
    throw new AshtrayOutputError("Codex returned an invalid Ashtray draft.");
  }

  const systems = [...new Set(value.systems)].toSorted();
  const layers = [...new Set(value.layers)];
  const changes = value.changes.map((change: unknown, index): AshtrayChange => {
    if (!isObject(change) || !isNameList(change.pair) || change.pair.length !== 2 ||
        !change.pair.every((system) => systems.includes(system)) || !isKind(change.kind) ||
        typeof change.layer !== "string" || !layers.includes(change.layer) ||
        typeof change.text !== "string" || !/[^\p{White_Space}]/u.test(change.text) ||
        lineControl.test(change.text) || typeof change.references !== "string" ||
        lineControl.test(change.references.replaceAll("\n", ""))) {
      throw new AshtrayOutputError(`Codex returned an invalid Ashtray change at position ${index + 1}.`);
    }
    const [first, second] = change.pair.toSorted();
    return {
      id: index + 1,
      pair: [first, second],
      kind: change.kind,
      layer: change.layer,
      text: change.text,
      references: change.references,
    };
  });
  const suffix = createHash("sha256").update(threadId).digest("hex").slice(0, 16);
  const name = `principia-${value.name.slice(0, 37)}-${suffix}`;
  return { name, systems, layers, changes };
}

export function finalDraftText(items: Iterable<ThreadItem>): string | undefined {
  let latest: AgentMessage | undefined;
  let final: AgentMessage | undefined;
  for (const item of items) {
    if (item.type !== "agentMessage") continue;
    latest = item;
    if (item.phase === "final_answer") final = item;
  }
  // If an older provider omits the message phase, only the last assistant item can serve as the final answer.
  const phase = latest?.phase;
  return final?.text ?? (phase === null || phase === undefined ? latest?.text : undefined);
}

async function runAshtray(binary: string, args: string[], input?: string): Promise<void> {
  const child = Bun.spawn([binary, "draft", ...args], {
    stdin: input === undefined ? "ignore" : new Blob([input]),
    stdout: "ignore",
    stderr: "pipe",
  });
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (exitCode !== 0) throw new Error(stderr.trim() || `Ashtray exited with status ${exitCode}.`);
}

export async function saveAshtrayDraft(threadId: string, text: string): Promise<AshtrayDraft> {
  const draft = parseDraft(text, threadId);
  const json = `${JSON.stringify({
    systems: draft.systems,
    layers: draft.layers,
    changes: draft.changes,
    next_change_id: draft.changes.length + 1,
  }, null, 2)}\n`;
  const home = homedir();
  const destination = join(home, ".ashtray", `${draft.name}.json`);

  async function alreadySaved(): Promise<boolean> {
    const existing = await lstat(destination).catch((error: unknown) => {
      if (isObject(error) && error.code === "ENOENT") return null;
      throw error;
    });
    if (!existing) return false;
    if (existing.isFile() && await readFile(destination, "utf8") === json) return true;
    throw new Error(`The Ashtray draft ${draft.name} already exists with different content.`);
  }

  if (await alreadySaved()) return draft;
  const path = [Bun.env.PATH, join(home, ".local", "bin"), join(home, ".cargo", "bin")]
    .filter(Boolean).join(delimiter);
  const binary = Bun.which("ashtray", { PATH: path });
  if (!binary) throw new Error("Install Ashtray to save this draft, then retry.");

  // Ashtray's rename claims an unused destination while holding its store lock.
  const staging = `principia-pending-${randomUUID()}`;
  await runAshtray(binary, ["set", staging, "--json", "-"], json);
  try {
    await runAshtray(binary, ["rename", staging, draft.name]);
  } catch (error) {
    await runAshtray(binary, ["delete", staging]).catch(() => {
      // Cleanup is best effort. Preserve the rename error if there is no saved draft.
    });
    if (!await alreadySaved()) throw error;
  }
  return draft;
}

const originalRequestHeading = "## Original request";
const approvedDraftHeading = "## Approved Ashtray draft";

export function ashtrayApprovalPrompt(original: string, draft: AshtrayDraft, comments?: string, managedCi = false): string {
  const prompt = [
    managedCi ? ashtrayManagedImplementationInstructions : "Implement the approved Ashtray draft.",
    originalRequestHeading,
    original,
    approvedDraftHeading,
    JSON.stringify(draft, null, 2),
  ];
  if (comments?.trim()) prompt.push("## Approval comments", comments);
  return prompt.join("\n\n");
}

export function approvalPromptMatchesDraft(text: string, original: string, draftName: string): boolean {
  // Read the generated draft section after the original request, which can include its own headings.
  const start = text.indexOf("\n\n");
  const draftSection = ["", originalRequestHeading, original, approvedDraftHeading, `{\n  "name": ${JSON.stringify(draftName)},`];
  return start !== -1 && text.startsWith(draftSection.join("\n\n"), start);
}

export async function completeAshtrayDraft(
  storage: AshtrayStorage,
  threadId: string,
  attempt: AshtrayChat,
  output: string | undefined,
  retry: boolean,
): Promise<AshtrayChat> {
  const result = { draft: null, clientId: attempt.clientId, permissions: attempt.permissions, approvedDraftName: null };
  try {
    const current = await storage.read(threadId);
    if (!current || current.clientId !== attempt.clientId || current.draft || (current.error && !retry)) {
      return current ?? { ...result, error: "Could not find the Ashtray drafting chat." };
    }
    if (!output?.trim()) throw new AshtrayOutputError("Codex did not return an Ashtray draft.");
    const draft = await (storage.saveDraft ? storage.saveDraft(threadId, output) : saveAshtrayDraft(threadId, output));
    const completed = { ...result, draft };
    await storage.write(threadId, completed);
    return completed;
  } catch (error) {
    const failed = {
      ...result,
      error: error instanceof Error ? error.message : "Codex could not complete the operation.",
      canRetrySave: !(error instanceof AshtrayOutputError),
    };
    await storage.write(threadId, failed).catch(() => {
      // Return the save failure to the caller even if it cannot be stored.
    });
    return failed;
  }
}
