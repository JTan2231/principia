import type { ModelOption, ModelSpeed } from "#src/shared/rpc";
import type { DeepReadonly } from "#src/shared/readonly";
import type { Options } from "./turn-options";
import { hasText } from "#src/shared/text";

const selectedModel = (catalog: DeepReadonly<ModelOption[]>, model?: string): DeepReadonly<ModelOption> | undefined =>
  catalog.find((entry: DeepReadonly<ModelOption>) => {
    if (hasText(model)) {
      return entry.model === model;
    }
    return entry.isDefault;
  });

const imageModel = async (list: Options["listModels"], model?: string, useFallback = false): Promise<DeepReadonly<ModelOption>> => {
  const catalog = await list();
  const selected = selectedModel(catalog, model);
  if (selected?.inputModalities.includes("image") === true) {
    return selected;
  }
  if (useFallback) {
    const fallback = catalog.find((entry: DeepReadonly<ModelOption>) => entry.inputModalities.includes("image"));
    if (fallback) {
      return fallback;
    }
  }
  throw new Error("Choose a model that accepts images to send images or video frames.");
};

const supportedSpeed = async (
  list: Options["listModels"], speed: ModelSpeed | undefined,
  { model, selected }: Readonly<{ model?: string; selected?: DeepReadonly<ModelOption> }>,
): Promise<ModelSpeed> => {
  if (!speed || speed === "normal") {
    return "normal";
  }
  const entry = selected ?? selectedModel(await list(), model);
  if (entry?.speeds.includes(speed) === true) {
    return speed;
  }
  return "normal";
};

export { imageModel, supportedSpeed };
