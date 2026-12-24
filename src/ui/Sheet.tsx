import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "../art/icons";

interface SheetProps {
  title: string;
  /** Omit to make the dialog mandatory: no close button, Escape or backdrop tap. */
  onClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "small" | "medium" | "large";
  className?: string;
}

/**
 * Bottom sheet on phones, centred dialog elsewhere. Built on <dialog>, so the
 * browser supplies the focus trap, inert background and top layer.
 */
export const Sheet = ({ title, onClose, children, footer, size = "medium", className }: SheetProps) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    // Start on the dialog itself so opening one never looks like a selection.
    dialog?.focus();
    return () => {
      dialog?.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`sheet sheet-${size} ${className ?? ""}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose?.();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div className="sheet-inner">
        <header className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          {onClose && (
            <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
              <Icon name="close" />
            </button>
          )}
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-foot">{footer}</footer>}
      </div>
    </dialog>
  );
};

export const Confirm = ({
  title,
  children,
  confirm,
  cancel = "Cancel",
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirm: string;
  cancel?: string;
  onConfirm: () => void;
  onClose: () => void;
}) => (
  <Sheet
    title={title}
    size="small"
    onClose={onClose}
    footer={
      <>
        <button type="button" className="button" onClick={onClose}>
          {cancel}
        </button>
        <button type="button" className="button button-primary" onClick={onConfirm}>
          {confirm}
        </button>
      </>
    }
  >
    <p>{children}</p>
  </Sheet>
);
