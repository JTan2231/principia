import React from "react";

interface ProjectConfiguration {
  readonly handleClose: () => void;
  readonly open: (projectId: string) => void;
  readonly openId: string;
  readonly visited: ReadonlySet<string>;
}

const useProjectConfiguration = (): ProjectConfiguration => {
  const [openId, setOpenId] = React.useState("");
  const [visited, setVisited] = React.useState<ReadonlySet<string>>(() => new Set());
  const open = React.useCallback((projectId: string) => {
    setVisited(previous => new Set(previous).add(projectId));
    setOpenId(projectId);
  }, []);
  const handleClose = React.useCallback(() => { setOpenId(""); }, []);
  return { handleClose, open, openId, visited };
};

export { useProjectConfiguration };
