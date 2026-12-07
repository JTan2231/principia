const projectInstructionsMaxBytes = 32_768;

interface ProjectInstructions {
  readonly mode: "checkout" | "override";
  readonly markdown: string;
}

export { type ProjectInstructions, projectInstructionsMaxBytes };
