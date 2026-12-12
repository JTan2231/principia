import { createRoot } from "react-dom/client";
import { App } from "#src/view/app";
import { ClipboardBridge } from "#src/view/clipboard-bridge";
import type { AppBridge } from "#src/shared/rpc";
import type { Channel } from "./types";
import { Context } from "./view";
import { Network } from "./bridge";

export function mount(root: Element, channel: Channel, local?: AppBridge) {
  const network = new Network(channel, local);
  network.start();
  const bridge = network.bridge;
  createRoot(root).render(
    <Context.Provider value={network}>
      <ClipboardBridge value={bridge.copyMessageText}>
        <App bridge={bridge} />
      </ClipboardBridge>
    </Context.Provider>,
  );
}
