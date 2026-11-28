import { Suspense, useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { Skeleton } from "./EmptyState";
import { BottomNav } from "./BottomNav";
import { CommandPalette } from "./CommandPalette";
import { useLiveSnapshot } from "../api/hooks";
import { useApplyAppearance } from "../lib/appearance";

export function AppShell() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  useLiveSnapshot();
  useApplyAppearance();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">Aller au contenu</a>
      <Sidebar open={sidebarOpen} onNavigate={() => setSidebarOpen(false)} />
      <div className="main-column">
        <TopBar onOpenPalette={() => setPaletteOpen(true)} onToggleSidebar={() => setSidebarOpen((o) => !o)} />
        <main id="main" tabIndex={-1} style={{ display: "contents" }}><Suspense fallback={<div className="page"><Skeleton rows={8} /></div>}><Outlet /></Suspense></main>
      </div>
      <BottomNav onMore={() => setSidebarOpen(true)} />
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}
