import type { ChatWorkspace } from "./use-chat-workspace";
import { useLayoutEffect } from "react";

type ComposerPosition = Readonly<Pick<HTMLTextAreaElement,
  "value" | "selectionStart" | "selectionEnd" | "selectionDirection" | "scrollTop" | "scrollLeft">>;

const maximumComposerHeight = 176;

const useComposerPosition = ({ viewport, navigation, visible }: ChatWorkspace, text: string): void => {
  const inputRef = viewport.composer;
  const savedRef = navigation.position.composer;
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!visible || !input) { return; }
    input.style.height = "auto";
    if (text !== "") { input.style.height = `${Math.min(input.scrollHeight, maximumComposerHeight)}px`; }
  }, [inputRef, text, visible]);

  // Each tab mounts its own form. Read its textarea before React removes or hides it.
  useLayoutEffect(() => {
    const input = inputRef.current;
    const position = savedRef.current;
    if (visible && input && position?.value === input.value) {
      input.setSelectionRange(position.selectionStart, position.selectionEnd, position.selectionDirection);
      input.scrollTo(position.scrollLeft, position.scrollTop);
    }
    return (): void => {
      if (!visible || !input) { return; }
      const { value, selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = input;
      savedRef.current = { scrollLeft, scrollTop, selectionDirection, selectionEnd, selectionStart, value };
    };
  }, [inputRef, savedRef, visible]);
};

export { type ComposerPosition, useComposerPosition };
