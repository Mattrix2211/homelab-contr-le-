import { createContext, useContext, useEffect, type ReactNode } from "react";

// A widget tells its frame it has nothing to show (with a short honest message), so the frame can apply the "if empty" policy
// (show / reduce to one line / hide). Widgets never invent data to fill a card.
type Report = (emptyMessage: string | null) => void;
const Ctx = createContext<Report>(() => {});
export const WidgetStateProvider = ({ report, children }: { report: Report; children: ReactNode }) => <Ctx.Provider value={report}>{children}</Ctx.Provider>;
export function useReportEmpty(isEmpty: boolean, message: string) {
  const report = useContext(Ctx);
  useEffect(() => { report(isEmpty ? message : null); return () => report(null); }, [isEmpty, message, report]);
}
