import { hasText } from "#src/shared/text";

const conversationOptions = (model?: string, effort?: string): { readonly model?: string; readonly effort?: string } => {
  const options: { model?: string; effort?: string } = {};
  if (hasText(model)) { options.model = model; }
  if (hasText(effort)) { options.effort = effort; }
  return options;
};
export { conversationOptions };
