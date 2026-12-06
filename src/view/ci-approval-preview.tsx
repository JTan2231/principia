import type { CiField } from "./ci-fields";
import { CiFields } from "./ci-fields";
import type { ManagedCiOptions } from "./snapshots";
import type { ManagedCiScope } from "#src/shared/managed-ci";
import React from "react";
import { ciEndpointLabels } from "./managed-ci";
import { hasText } from "#src/shared/text";
import { labels } from "./labels";

const workflowFields = (repository: string, scope: Readonly<ManagedCiScope>): CiField[] => [
    [labels.repository, repository],
    [labels.config, scope.config, "code"],
    [labels.endpoint, ciEndpointLabels[scope.endpoint]],
  ];

const CiApprovalPreview = ({ scope, options, error, loading, onScopeChange, disabled }: {
  readonly scope?: Readonly<ManagedCiScope>;
  readonly options: ManagedCiOptions | null;
  readonly error?: string;
  readonly loading: boolean;
  readonly onScopeChange: (id: string) => void;
  readonly disabled: boolean;
}) : React.ReactNode  => {
  const change = React.useCallback((event: React.ChangeEvent<HTMLSelectElement>) => {
    onScopeChange(event.currentTarget.value);
  }, [onScopeChange]);
  if (loading) {return <output>{labels.loadingTeleteWorkflows}</output>;}
  if (hasText(error)) {return <p role="alert">{error}</p>;}
  if (!scope || !options) {return false;}
  const choices = options.scopes.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>);
  return <div className="ci-approval-settings">
    <label>{labels.teleteWorkflow}<select className="settings-picker" value={scope.id} disabled={disabled}
      onChange={change}>{choices}</select></label>
    <CiFields fields={workflowFields(options.repository, scope)} />
  </div>;
};

export { CiApprovalPreview };
