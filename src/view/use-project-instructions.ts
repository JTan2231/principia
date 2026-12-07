import type { AppBridge } from "#src/shared/rpc";
import type { Lifetime } from "./use-async-request";
import type { ProjectInstructions } from "#src/shared/project-instructions";
import React from "react";
import { messageFor } from "./feed";
import { projectInstructionsMaxBytes } from "#src/shared/project-instructions";
import { settleRequest } from "./settle-request";
import { useAsyncRequest } from "./use-async-request";

type InstructionsBridge = Readonly<Pick<AppBridge, "getProjectInstructions" | "setProjectInstructions">>;

interface InstructionsOptions {
  readonly bridge: InstructionsBridge;
  readonly projectId: string;
  readonly onClose: () => void;
}

interface InstructionsEditor {
  readonly draft?: Readonly<ProjectInstructions>;
  readonly error: string;
  readonly retry: () => void;
  readonly saving: boolean;
  readonly submit: (event: React.SubmitEvent<HTMLFormElement>) => void;
  readonly update: (draft: Readonly<ProjectInstructions>) => void;
  readonly validation: string;
}

const textEncoder = new TextEncoder();

const validateMarkdown = (markdown: string): string => {
  if (!markdown.isWellFormed()) {
    return "Replace invalid Unicode characters before you save.";
  }
  if (markdown.length > projectInstructionsMaxBytes || textEncoder.encode(markdown).length > projectInstructionsMaxBytes) {
    return "Use at most 32 KiB of UTF-8 text.";
  }
  return "";
};

const useInstructionsDraft = (bridge: InstructionsBridge, projectId: string): {
  readonly draft?: Readonly<ProjectInstructions>;
  readonly error: string;
  readonly retry: () => void;
  readonly setError: (error: string) => void;
  readonly update: (draft: Readonly<ProjectInstructions>) => void;
} => {
  const [draft, setDraft] = React.useState<Readonly<ProjectInstructions>>();
  const [error, setError] = React.useState("");
  const load = React.useCallback(async (signal: Lifetime): Promise<void> => {
    setError("");
    try {
      const saved = await bridge.getProjectInstructions({ projectId });
      if (!signal.aborted) {
        setDraft(saved ?? { markdown: "", mode: "checkout" });
      }
    } catch (error_) {
      if (!signal.aborted) {
        setError(`Could not load project instructions. ${messageFor(error_)}`);
      }
    }
  }, [bridge, projectId]);
  const retry = useAsyncRequest(true, load);
  const update = React.useCallback((value: Readonly<ProjectInstructions>) => {
    setError("");
    setDraft(value);
  }, []);
  return { draft, error, retry, setError, update };
};

const useProjectInstructions = ({ bridge, projectId, onClose }: InstructionsOptions): InstructionsEditor => {
  const { draft, error, retry, setError, update } = useInstructionsDraft(bridge, projectId);
  const [saving, setSaving] = React.useState(false);
  const savingRequest = React.useRef(false);
  const validation = validateMarkdown(draft?.markdown ?? "");
  const save = React.useCallback(async (value: Readonly<ProjectInstructions>): Promise<void> => {
    savingRequest.current = true;
    setSaving(true);
    setError("");
    await settleRequest(async () => {
      await bridge.setProjectInstructions({ ...value, projectId });
      onClose();
    }, (error_) => {
      setError(`Could not save project instructions. ${messageFor(error_)}`);
    }, () => {
      savingRequest.current = false;
      setSaving(false);
    });
  }, [bridge, onClose, projectId, setError]);
  const submit = React.useCallback((event: React.SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (draft && !savingRequest.current && validation === "") {
      void save(draft);
    }
  }, [draft, save, validation]);
  return { draft, error, retry, saving, submit, update, validation };
};

export { type InstructionsBridge, type InstructionsEditor, useProjectInstructions };
