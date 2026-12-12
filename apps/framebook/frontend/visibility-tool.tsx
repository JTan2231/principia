import type React from "react";
import { Tool } from "./controls";

const VisibilityTool = ({ visible, name, toggle, original }: {
  readonly visible: boolean;
  readonly name: string;
  readonly toggle: () => void;
  readonly original: boolean;
}): React.ReactElement => {
  if (visible) { return <Tool name="eye" label={`Hide ${name}`} action={toggle} disabled={original} />; }
  return <Tool name="hidden" label={`Show ${name}`} action={toggle} disabled={original} />;
};

export { VisibilityTool };
