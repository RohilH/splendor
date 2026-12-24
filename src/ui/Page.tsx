import type { ReactNode } from "react";
import { Icon } from "../art/icons";

/** Scrollable page with a back button, used by everything except home and the table. */
export const Page = ({
  title,
  onBack,
  backLabel = "Back",
  side,
  children,
  footer,
}: {
  title: string;
  onBack: () => void;
  backLabel?: string;
  side?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) => (
  <div className="page">
    <header className="page-head">
      <button type="button" className="icon-button" aria-label={backLabel} onClick={onBack}>
        <Icon name="back" />
      </button>
      <h1>{title}</h1>
      {side}
    </header>
    <main className="page-body">
      <div className="page-column">{children}</div>
    </main>
    {footer && (
      <footer className="page-foot">
        <div className="page-column">{footer}</div>
      </footer>
    )}
  </div>
);
