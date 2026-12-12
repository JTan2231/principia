import React from "react";

const Modal = ({ title, children, cancel }: {
  readonly title: string;
  readonly children: React.ReactNode;
  readonly cancel: () => void;
}): React.ReactElement => {
  const ref = React.useRef<HTMLDialogElement>(null);
  const id = React.useId();
  React.useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return (): void => { element?.close(); };
  }, []);
  const onCancel = React.useCallback((event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    cancel();
  }, [cancel]);
  return <dialog ref={ref} aria-labelledby={id} onCancel={onCancel}>
    <h2 id={id}>{title}</h2>
    {children}
  </dialog>;
};

export { Modal };
