import { Icon } from "./icon";
import React from "react";

const ComposerSignIn = ({
  signingIn,
  accountAction,
  disabled,
  statusText,
}: {
  readonly signingIn: boolean;
  readonly accountAction: () => void;
  readonly disabled: boolean;
  readonly statusText: string;
}): React.ReactNode => {
  let signInHint = "Sign in to send messages.";
  let buttonClass = "primary-button";
  if (signingIn) {
    signInHint = "Continue in your browser.";
    buttonClass = "secondary-button";
  }
  return (
    <div className="composer-signin">
      <div>
        <Icon name="account" />
        <output>{signInHint}</output>
      </div>
      <button className={buttonClass} type="button" onClick={accountAction} disabled={disabled}>
        {statusText}
      </button>
    </div>
  );
};

export { ComposerSignIn };
