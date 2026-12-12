import React from "react";

interface FieldProps {
  readonly value: string;
  readonly label: string;
  readonly onCommit: (value: string) => void;
  readonly numeric?: boolean;
  readonly disabled?: boolean;
  readonly onFocus?: () => void;
}

const fieldType = (numeric: boolean): { readonly type: string; readonly step?: string } => {
  if (numeric) { return { step: "any", type: "number" }; }
  return { type: "text" };
};

const CommitField = ({ value, label, onCommit, numeric = false, disabled, onFocus }: FieldProps): React.ReactElement => {
  const [draft, setDraft] = React.useState({ initial: value, text: value });
  if (draft.initial !== value) { setDraft({ initial: value, text: value }); }
  const onChange = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setDraft({ initial: value, text: event.currentTarget.value });
  }, [value]);
  const onBlur = React.useCallback(() => {
    const { text } = draft;
    if (text.trim().length > 0 && text !== value && (!numeric || Number.isFinite(Number(text)))) {
      onCommit(text);
    } else {
      setDraft({ initial: value, text: value });
    }
  }, [draft, numeric, onCommit, value]);
  const onKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.currentTarget.value = value;
      setDraft({ initial: value, text: value });
    }
    if (event.key === "Enter") { event.currentTarget.blur(); }
  }, [value]);
  const { type, step } = fieldType(numeric);
  return <input value={draft.text} aria-label={label} type={type} step={step}
    onFocus={onFocus} disabled={disabled} spellCheck={false}
    onChange={onChange} onBlur={onBlur} onKeyDown={onKeyDown} />;
};

export { CommitField };
