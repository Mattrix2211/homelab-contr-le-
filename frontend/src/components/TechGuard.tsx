import type { ReactNode } from "react";
import { useAuth } from "../store/auth";
import { EmptyState } from "./EmptyState";

/** Homelab pages: an account with no technical right at all is told so (the navigation does not offer them either). The server refuses the data anyway. */
export function TechGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  if (user && user.techAccess === false) return <EmptyState title="Homelab" description="Vous n’avez accès à aucune ressource Homelab." />;
  return <>{children}</>;
}
