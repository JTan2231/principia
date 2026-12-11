import { ChatMain } from "./chat-main";
import type { ChatMainProps } from "./chat-main";
import React from "react";
import { TeleteDashboard } from "./telete-dashboard";

const WorkspaceMain = (props: ChatMainProps): React.ReactNode => {
  const { bridge, connection, feeds, navigation } = props.workspace;
  return <>
    <ChatMain workspace={props.workspace} accountAction={props.accountAction} openConfirmation={props.openConfirmation}
      statusText={props.statusText} addProjectFolder={props.addProjectFolder}
      openProjectInstructions={props.openProjectInstructions} openProjectConfiguration={props.openProjectConfiguration} />
    {navigation.surface === "telete" && <TeleteDashboard bridge={bridge} navigation={navigation}
      chats={feeds.chats} listedChats={feeds.listedChats} ready={connection.ready} revision={connection.revision} />}
  </>;
};

export { WorkspaceMain };
