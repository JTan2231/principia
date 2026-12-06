import { Icon } from "./icon";
import React from "react";
import type { SidebarProps } from "./chat-sidebar-types";

type SidebarNavigation = Pick<SidebarProps["navigation"], "sidebarOpen" | "setSidebarOpen">;

const SidebarToggle = ({ navigation }: { readonly navigation: SidebarNavigation }): React.ReactNode => {
  const { sidebarOpen, setSidebarOpen } = navigation;
  const toggle = React.useCallback(() => { setSidebarOpen(value => !value); }, [setSidebarOpen]);
  return <button type="button" className="icon-button sidebar-toggle" aria-label="Toggle sidebar"
    aria-controls="workspace-sidebar" aria-expanded={sidebarOpen} onClick={toggle}>
    <Icon name="sidebar" />
  </button>;
};

export { SidebarToggle, type SidebarNavigation };
