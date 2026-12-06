interface Field {
  readonly name: string;
  readonly kind?: "number" | "choice" | "json";
  readonly choices?: readonly string[];
  readonly placeholder?: string;
  readonly help?: string;
}

interface Group {
  readonly name: string;
  readonly fields: readonly Field[];
  readonly groups?: readonly Group[];
  readonly required?: boolean;
}

type Value = string | Fields;
type Fields = Readonly<ReadonlyMap<string, Value>>;

const toggles = ["true", "false"] as const;
const projectFields: readonly Field[] = [
  { name: "repo", placeholder: "." },
  { name: "state", placeholder: ".git/telete-state" },
  { choices: ["global", "repository"], kind: "choice", name: "queue", placeholder: "Default (global)" },
  { choices: toggles, kind: "choice", name: "amend_fix", placeholder: "Default (false)" },
  { choices: toggles, kind: "choice", name: "amend_repair", placeholder: "Default (false)" },
  { kind: "number", name: "max_auto_repairs", placeholder: "1" },
  { kind: "number", name: "wake_interval_seconds", placeholder: "180" },
  { help: "Enter a JSON object.", kind: "json", name: "parameters", placeholder: "{}" },
];

const commandFields: readonly Field[] = [
  { name: "program" },
  { kind: "number", name: "timeout_seconds", placeholder: "No limit" },
  { help: "Enter a JSON array of strings.", kind: "json", name: "args", placeholder: "[]" },
  { help: "Enter a JSON object with string values.", kind: "json", name: "env", placeholder: "{}" },
];

const command = (name: string, required = false): Group => ({ fields: commandFields, name, required });

const firstArgumentField = 2;
const wakeCommand: Group = {
  fields: [
    { help: "Enter an absolute executable path.", name: "program" },
    { kind: "number", name: "timeout_seconds", placeholder: "30" },
    ...commandFields.slice(firstArgumentField),
  ],
  name: "wake",
};

const commandGroups = [
  command("check", true), command("analyze"), command("fix"), command("repair"),
  command("prepare"), command("deploy"), wakeCommand,
];

const workflowGroups: readonly Group[] = [
  ...commandGroups,
  {
    fields: [
      { choices: ["automatic", "manual", "off"], kind: "choice", name: "mode", placeholder: "Default (automatic)" },
      { name: "branch", placeholder: "main" },
    ],
    name: "integration",
  },
  {
    fields: [
      { name: "target" }, { name: "base" },
      { kind: "number", name: "max_auto_repairs", placeholder: "1" },
    ],
    groups: [command("compose", true), command("merge_repair"), command("check"), command("repair")],
    name: "batch",
  },
];

export { type Field, type Fields, type Group, type Value, projectFields, toggles, workflowGroups };
