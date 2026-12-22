import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

import { ChatHistorySidebar } from "./ChatHistorySidebar";
import type { ChatSession } from "./chatHistoryApi";

const now = new Date().toISOString();
const LONG = "Colocalisation of IBD credible sets with eQTLs across immune cell types";

const session: ChatSession = { id: "s1", title: LONG, createdAt: now, updatedAt: now, projectId: null };

type Rename = (sessionId: string, title: string) => Promise<void>;

const renderSidebar = (onRenameSession: Rename) =>
  render(
    <ChatHistorySidebar
      sessions={[session]}
      activeSessionId={null}
      onSelectSession={vi.fn()}
      onNewChat={vi.fn()}
      onNewSecretChat={vi.fn()}
      onDeleteSession={vi.fn()}
      onTogglePinSession={vi.fn()}
      loading={false}
      onRenameSession={onRenameSession}
    />,
  );

const openRename = () => {
  fireEvent.mouseEnter(screen.getByText(LONG));
  fireEvent.click(screen.getByRole("button", { name: `conversation menu: ${LONG}` }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  return screen.getByRole("textbox", { name: `Rename conversation: ${LONG}` });
};

describe("ChatHistorySidebar conversation rename", () => {
  it("renames from the row menu with Enter, trimming the name", async () => {
    const onRename = vi.fn<Rename>().mockResolvedValue(undefined);
    renderSidebar(onRename);

    const field = openRename();
    expect(field).toHaveValue(LONG);
    await waitFor(() => expect(field).toHaveFocus());
    fireEvent.change(field, { target: { value: "  IBD coloc " } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    expect(onRename).toHaveBeenCalledWith("s1", "IBD coloc");
  });

  it("Esc, an unchanged name and a blank name all close without saving", () => {
    const onRename = vi.fn<Rename>();
    renderSidebar(onRename);

    fireEvent.keyDown(openRename(), { key: "Escape" });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    fireEvent.keyDown(openRename(), { key: "Enter" });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    const field = openRename();
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();

    expect(onRename).not.toHaveBeenCalled();
  });

  it("keeps the field open and shows the reason when the rename fails", async () => {
    renderSidebar(vi.fn<Rename>().mockRejectedValue(new Error("Session not found")));

    const field = openRename();
    fireEvent.change(field, { target: { value: "IBD coloc" } });
    fireEvent.keyDown(field, { key: "Enter" });

    expect(await screen.findByText("Session not found")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("IBD coloc");
  });
});

describe("ChatHistorySidebar full-title tooltip", () => {
  const widths = (scrollWidth: number, clientWidth: number) => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scrollWidth);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(clientWidth);
  };
  afterEach(() => vi.restoreAllMocks());

  it("shows the whole title on hover when the row cuts it short", async () => {
    widths(400, 180);
    renderSidebar(vi.fn<Rename>());
    fireEvent.mouseOver(screen.getByText(LONG));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(LONG);
  });

  it("stays out of the way when the title fits", async () => {
    widths(180, 180);
    vi.useFakeTimers();
    try {
      renderSidebar(vi.fn<Rename>());
      fireEvent.mouseOver(screen.getByText(LONG));
      await vi.advanceTimersByTimeAsync(2000);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
