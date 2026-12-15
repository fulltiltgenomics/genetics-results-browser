import { create } from "zustand";
import { persist } from "zustand/middleware";

/** the chat lives off its history list, the table pages off the width, so each remembers its own */
export type SidebarKind = "chat" | "page";

interface SidebarState {
  collapsed: Record<SidebarKind, boolean>;
  setCollapsed: (kind: SidebarKind, collapsed: boolean) => void;
}

export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => ({
      collapsed: { chat: false, page: true },
      setCollapsed: (kind, collapsed) =>
        set((state) => ({ collapsed: { ...state.collapsed, [kind]: collapsed } })),
    }),
    { name: "sidebar-storage" }
  )
);
