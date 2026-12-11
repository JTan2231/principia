import type { AppBridge } from "#src/shared/rpc";
import { createContext } from "react";

const ClipboardBridge = createContext<AppBridge["copyMessageText"] | false>(false);

export { ClipboardBridge };
