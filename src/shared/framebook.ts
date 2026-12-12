import type { EditorCommand, OpenDocument, SaveResult } from "#framebook/shared/editor-host";
import type { DeepReadonly } from "./readonly";
import type { Frame } from "#framebook/core/model";
import type { RPCSchema } from "electrobun/view";

interface Operation<Params, Result> {
  params: DeepReadonly<Params>;
  response: Result;
}

// A dedicated port supplies the tab identity. The editor can only request these operations.
interface EditorOperations {
  framebookOpen: Operation<undefined, OpenDocument | null>;
  framebookAdd: Operation<undefined, Frame | null>;
  framebookSave: Operation<{ frames: Frame[]; path: string | null; }, SaveResult | null>;
  framebookExport: Operation<{ frame: Frame; }, string | null>;
  framebookReveal: Operation<{ path: string; }, void>;
  framebookRead: Operation<undefined, string>;
  framebookWrite: Operation<{ text: string; }, void>;
  framebookMenu: Operation<{ enabled: EditorCommand[]; }, void>;
}

type HostPort = RPCSchema<{
  requests: Pick<EditorOperations, keyof EditorOperations>;
  messages: { command: EditorCommand; };
}>;

type EditorPort = RPCSchema<{
  requests: { confirmClose: Operation<undefined, boolean>; };
  messages: { dirty: boolean; ready: boolean; focus: boolean; };
}>;

interface Instance { readonly id: string; }

type FramebookRequests = {
  [Key in keyof EditorOperations]: Operation<
    EditorOperations[Key]["params"] extends undefined ? Instance : Instance & EditorOperations[Key]["params"],
    EditorOperations[Key]["response"]
  >;
} & {
  framebookStart: Operation<Instance, void>;
  framebookRelease: Operation<Instance, void>;
  framebookFocus: Operation<Instance & { active: boolean; }, void>;
};

interface EditorAction extends Instance { readonly command: EditorCommand; }

export type { EditorAction, EditorPort, FramebookRequests, HostPort };
