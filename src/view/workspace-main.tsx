import { ChatMain } from "./chat-main";
import type { ChatMainProps } from "./chat-main";
import React from "react";
import { TeleteDashboard } from "./telete-dashboard";

const WorkspaceMain = ({ accountAction, openConfirmation, statusText, workspace }: ChatMainProps): React.ReactNode => {
  const { bridge, navigation } = workspace;
  return <>
    <ChatMain workspace={workspace} accountAction={accountAction} openConfirmation={openConfirmation} statusText={statusText} />
    {navigation.surface === "telete" && <TeleteDashboard bridge={bridge} navigation={navigation} />}
  </>;
};

export { WorkspaceMain };
