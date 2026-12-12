import type { AppBridge } from "#src/shared/rpc";
import { createContext } from "react";

const ImageBridge = createContext<Pick<AppBridge, "readImage" | "readMarkdownImage" | "readVideo"> | false>(false);

export { ImageBridge };
