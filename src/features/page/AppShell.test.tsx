import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { useLastChatStore } from "../../store/store.lastChat";
import { useSidebarStore, type SidebarKind } from "../../store/store.sidebar";
import { useAuthStore } from "../../store/useAuth";
import { AppShell } from "./AppShell";

vi.mock("../chat/schemaApi", () => ({ useSchema: () => ({ data: undefined }) }));
vi.mock("../chat/SchemaDrawer", () => ({ SchemaDrawer: () => null }));
vi.mock("../chat/ToolsDialog", () => ({ ToolsDialog: () => null }));
vi.mock("../chat/DatasetsDialog", () => ({ DatasetsDialog: () => null }));
vi.mock("../chat/FeedbackDialog", () => ({ FeedbackDialog: () => null }));
vi.mock("../chat/InstructionsDialog", () => ({ InstructionsDialog: () => null }));
vi.mock("../chat/MemoryDialog", () => ({ MemoryDialog: () => null }));
vi.mock("./McpTokenDialog", () => ({ default: () => null }));

beforeEach(() => {
  useSidebarStore.setState({ collapsed: { chat: false, page: true } });
  useLastChatStore.setState({ sessionId: null });
  useAuthStore.setState({ isAuthenticated: null, isAdmin: false, user: null, accessGrants: null });
});

const renderShell = (path: string, kind: SidebarKind) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell kind={kind}>page</AppShell>
    </MemoryRouter>
  );

const navAt = (path: string) => {
  renderShell(path, "page");
  return within(screen.getByRole("navigation", { name: "main" }));
};

describe("AppShell navigation", () => {
  it("links to the chat and the annotation tool, in that order, and not to the gene evidence page", () => {
    const links = navAt("/about").getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Chat", "/"],
      ["Anno", "/anno"],
    ]);
    expect(links.every((a) => !a.hasAttribute("aria-current"))).toBe(true);
  });

  it.each([
    ["/", "Chat"],
    ["/chat/abc", "Chat"],
    ["/anno", "Anno"],
    ["/ld", "Anno"],
  ])("marks the page %s is part of as current", (path, label) => {
    const current = navAt(path)
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual([label]);
  });

  it("leads back to the conversation that was open last", () => {
    useLastChatStore.setState({ sessionId: "abc" });
    const chat = navAt("/anno").getByRole("link", { name: "Chat" });
    expect(chat).toHaveAttribute("href", "/chat/abc");
  });

  it("keeps the Chat link on the conversation in view", () => {
    useLastChatStore.setState({ sessionId: "abc" });
    const chat = navAt("/chat/def").getByRole("link", { name: "Chat" });
    expect(chat).toHaveAttribute("href", "/chat/def");
  });

  it("marks nothing as current on the gene evidence page, which has no link", () => {
    const links = navAt("/gene/APOE").getAllByRole("link");
    expect(links.every((a) => !a.hasAttribute("aria-current"))).toBe(true);
  });
});

describe("AppShell sidebar", () => {
  it("starts open on the chat and collapsed on the table pages", () => {
    const { unmount } = renderShell("/", "chat");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
    unmount();
    renderShell("/anno", "page");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Collapse sidebar" })).not.toBeInTheDocument();
  });

  it("remembers a collapse for the kind of page it was made on, and moves the focus along", () => {
    const { unmount } = renderShell("/", "chat");
    fireEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toHaveFocus();
    expect(JSON.parse(localStorage.getItem("sidebar-storage")!).state.collapsed).toEqual({
      chat: true,
      page: true,
    });
    unmount();
    renderShell("/", "chat");
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
  });

  it("holds the admin page, the theme and the logout in the account menu", () => {
    useAuthStore.setState({ isAuthenticated: true, isAdmin: true, user: "a@example.org" });
    renderShell("/", "chat");
    fireEvent.click(screen.getByRole("button", { name: "Account: a@example.org" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Admin",
      "Instructions",
      "Memory",
      "Dark mode",
      "Logout",
    ]);
  });

  it("offers a login, and no admin entry, to a visitor who is not signed in", () => {
    renderShell("/", "chat");
    expect(screen.getByRole("button", { name: "Login" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Account/ })).not.toBeInTheDocument();
  });
});
