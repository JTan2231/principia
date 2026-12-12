import { Icon } from "./icon";
import type { IconName } from "./icon";
import type React from "react";

interface ToolProps {
  readonly name: IconName;
  readonly label: string;
  readonly text?: string;
  readonly action: () => void;
  readonly active?: boolean;
  readonly disabled?: boolean;
  readonly primary?: boolean;
}

const Tool = ({ name, label, text, action, active, disabled, primary }: ToolProps): React.ReactElement => {
  const classes = ["tool"];
  if (active === true) { classes.push("active"); }
  if (primary === true) { classes.push("primary"); }
  return <button type="button" className={classes.join(" ")} title={label} aria-label={label}
    aria-pressed={active} onClick={action} disabled={disabled}>
    <Icon name={name} />
    {Boolean(text) && <span>{text}</span>}
  </button>;
};

export { Tool };
