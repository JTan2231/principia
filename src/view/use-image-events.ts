import type { AttachmentFile } from "./attachment-file";
import React from "react";

interface AttachmentFiles { readonly length: number; readonly [index: number]: AttachmentFile; }
interface FileClipboardEvent { readonly preventDefault: () => void; readonly clipboardData: { readonly files: AttachmentFiles; }; }
interface FileDropEvent { readonly preventDefault: () => void; readonly dataTransfer: { readonly files: AttachmentFiles; readonly types: readonly string[]; }; }

// oxlint-disable-next-line unicorn/prefer-spread -- Copy from the readonly indexed FileList interface.
const selectedFiles = (files: AttachmentFiles): AttachmentFile[] => Array.from(files);

const useImageEvents = (attach: (files: readonly AttachmentFile[]) => void, inputDisabled: boolean): {
  readonly handlePaste: (event: FileClipboardEvent) => void;
  readonly handleDrop: (event: FileDropEvent) => void;
  readonly handleDragOver: (event: FileDropEvent) => void;
} => {
  const paste = React.useCallback((event: FileClipboardEvent) => {
    if (event.clipboardData.files.length === 0) { return; }
    event.preventDefault();
    if (!inputDisabled) { attach(selectedFiles(event.clipboardData.files)); }
  }, [attach, inputDisabled]);
  const drop = React.useCallback((event: FileDropEvent) => {
    if (!event.dataTransfer.types.includes("Files")) { return; }
    event.preventDefault();
    if (!inputDisabled) { attach(selectedFiles(event.dataTransfer.files)); }
  }, [attach, inputDisabled]);
  const dragOver = React.useCallback((event: FileDropEvent) => {
    if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); }
  }, []);
  return { handleDragOver: dragOver, handleDrop: drop, handlePaste: paste };
};

export { useImageEvents };
