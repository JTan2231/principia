import type { DashboardProps, JobPosition } from "./telete-dashboard";
import React from "react";
import { TeleteDashboard } from "./telete-dashboard";

const TeleteTab = ({ active, bridge, navigation, chats, listedChats, ready, revision }: DashboardProps & { readonly active: boolean }): React.ReactNode => {
  const savedRef = React.useRef<JobPosition | false>(false);
  return active && <TeleteDashboard bridge={bridge} navigation={navigation} savedRef={savedRef}
    chats={chats} listedChats={listedChats} ready={ready} revision={revision} />;
};

export { TeleteTab };
