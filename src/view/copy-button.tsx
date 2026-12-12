import type { AppBridge } from "#src/shared/rpc";
import { Icon } from "./icon";
import React from "react";
import { labels } from "./labels";
import { messageFor } from "./feed";

type CopyStatus = "ready" | "copying" | "copied" | { readonly error: string; };
const confirmationDurationMs = 2500;

const feedbackFor = (status: CopyStatus): string => {
  if (typeof status === "object") { return status.error; }
  if (status === "copied") { return labels.copied; }
  return "";
};

const CopyButton = ({ text, copyMessageText, label, icon = "copy" }: {
  readonly text: string;
  readonly copyMessageText: AppBridge["copyMessageText"];
  readonly label: string;
  readonly icon?: "copy" | "link";
}): React.ReactNode => {
  const [status, setStatus] = React.useState<CopyStatus>("ready");
  React.useEffect(() => {
    const timeout = status === "copied" && globalThis.setTimeout(() => { setStatus("ready"); }, confirmationDurationMs);
    return (): void => { if (timeout !== false) { globalThis.clearTimeout(timeout); } };
  }, [status]);

  const copy = React.useCallback(async (): Promise<void> => {
    if (status === "copying") { return; }
    setStatus("copying");
    try {
      await copyMessageText({ text });
      setStatus("copied");
    } catch (error) {
      setStatus({ error: `${labels.copyFailed} ${messageFor(error)}` });
    }
  }, [copyMessageText, status, text]);
  const handleCopy = React.useCallback(() => { void copy(); }, [copy]);

  return <>
    <output className="copy-status" data-failed={typeof status === "object"}>{feedbackFor(status)}</output>
    <button type="button" className="icon-button" aria-label={label} title={label}
      aria-disabled={status === "copying"} onClick={handleCopy}>
      <Icon name={icon} size={16} />
    </button>
  </>;
};

export { CopyButton };
