import type { ModelSpeed } from "#src/shared/rpc";
import { hasText } from "#src/shared/text";

const conversationOptions = (model?: string, effort?: string, speed?: ModelSpeed): { readonly model?: string; readonly effort?: string; readonly speed?: ModelSpeed } => {
  const options: { model?: string; effort?: string; speed?: ModelSpeed } = {};
  if (speed) { options.speed = speed; }
  if (hasText(model)) { options.model = model; }
  if (hasText(effort)) { options.effort = effort; }
  return options;
};
export { conversationOptions };
