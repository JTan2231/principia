import { Icon } from "./icon";
import React from "react";
import { labels } from "./labels";

const SidebarBrand = (): React.ReactNode => {
  const brandMark = <span className="brand-mark"><Icon name="brand" size={20} /></span>;
  return <div className="brand">
    {brandMark}
    <span>{labels.principia}</span>
  </div>;
};

export { SidebarBrand };
