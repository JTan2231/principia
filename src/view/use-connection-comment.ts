import React from "react";

const useConnectionComment = (): {
  readonly openConnection: number | false;
  readonly toggle: (connectionId: number) => void;
} => {
  const [openConnection, setOpenConnection] = React.useState<number | false>(false);
  const toggle = React.useCallback((connectionId: number) => {
    setOpenConnection(previous => {
      if (previous === connectionId) { return false; }
      return connectionId;
    });
  }, []);
  return { openConnection, toggle };
};

export { useConnectionComment };
