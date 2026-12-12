import type { CollaborationMode } from "./generated/CollaborationMode";
import type { Methods } from "./rpc-methods";
import type { ProjectInstructions } from "#src/shared/project-instructions";
import { hasText } from "#src/shared/text";

type InstructionOverrides = Pick<Methods["thread/start"][0], "config" | "developerInstructions">;

const projectDeveloperInstructions = (instructions: Readonly<ProjectInstructions> | null, workflow?: string): string | undefined => {
  if (instructions?.mode !== "override") {
    return workflow;
  }
  const document = [
    "# Principia project AGENTS.md",
    "Use this AGENTS.md for the current turn. It supersedes earlier project guidance in this chat. Follow Principia's chat and workflow instructions.",
    instructions.markdown,
  ].join("\n\n");
  return [workflow, document].filter((value) => hasText(value)).join("\n\n");
};

const projectInstructionOverrides = (
  linked: boolean,
  instructions: Readonly<ProjectInstructions> | null,
  workflow?: string,
): InstructionOverrides => ({
  ...(linked && {
    config: {
      thread_unload_delay_secs: 0,
      ...((Boolean(instructions) || hasText(workflow)) && { include_collaboration_mode_instructions: true }),
      ...(instructions?.mode === "override" && { project_doc_max_bytes: 0 }),
    },
  }),
  developerInstructions: projectDeveloperInstructions(instructions, workflow),
});

const projectTurnInstructions = (instructions: Readonly<ProjectInstructions> | null, workflow?: string): string | undefined => {
  if (instructions?.mode === "checkout") {
    const checkout = "Use the current Codex checkout instructions for this turn. Earlier Principia project AGENTS.md text applies only to earlier turns.";
    return [workflow, checkout].filter((value) => hasText(value)).join("\n\n");
  }
  return projectDeveloperInstructions(instructions, workflow);
};

const instructionMode = (model: string | null | undefined, effort: string | null, instructions: string): CollaborationMode => {
  if (!hasText(model)) {
    throw new Error("Codex could not determine the chat's model.");
  }
  return { mode: "default", settings: { developer_instructions: instructions, model, reasoning_effort: effort } };
};

export { instructionMode, projectInstructionOverrides, projectTurnInstructions };
