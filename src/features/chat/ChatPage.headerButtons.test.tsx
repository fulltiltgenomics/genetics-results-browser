import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router";
import { http, HttpResponse } from "msw";

import { server } from "../../test/msw/server";
import ChatPage from "./ChatPage";
import { useAuthStore } from "../../store/useAuth";

// the chat surface is irrelevant to the header; stubbed out like the other ChatPage tests
vi.mock("./LLMChat", () => ({ LLMChat: () => null }));
vi.mock("../page/McpTokenDialog", () => ({ default: () => null }));
vi.mock("./DatasetsDialog", () => ({ DatasetsDialog: () => null }));
vi.mock("./ToolsDialog", () => ({ ToolsDialog: () => null }));
vi.mock("./SchemaDrawer", () => ({ SchemaDrawer: () => null }));
vi.mock("./FeedbackDialog", () => ({ FeedbackDialog: () => null }));
vi.mock("./AboutDialog", () => ({ AboutDialog: () => null }));
vi.mock("./MemoryDialog", () => ({ MemoryDialog: () => null }));
vi.mock("./AccessGrantDialog", () => ({ AccessGrantDialog: () => null }));
vi.mock("./schemaApi", () => ({ useSchema: () => ({ data: undefined }) }));

// the flag is read from the build's env at module load, so the mock hands out a getter that
// each test can flip instead of one value fixed for the whole file
const toolsButton = vi.hoisted(() => ({ shown: true }));
vi.mock("../../config/showToolsButton", () => ({
  get SHOW_TOOLS_BUTTON() {
    return toolsButton.shown;
  },
}));

const now = "2026-09-13T00:00:00Z";

// MUI's Tooltip puts its title on the child as aria-label, so a wrapped button is found by its
// tooltip, not its caption
const MOVE_TO = "File this conversation in a project";
// a menu entry's name is its label followed by its hint
const TOOLS = /What the assistant can call$/;
const GRANT = /Grant temporary access$/;

const openInfoMenu = () => fireEvent.click(screen.getByRole("button", { name: "Help and data" }));

const wireProject = (id: string, name: string) => ({
  id,
  name,
  created_at: now,
  updated_at: now,
  last_activity_at: now,
  session_count: 0,
});

const session = { id: "s1", title: "APOE and lipids", created_at: now, updated_at: now, project_id: "p1" };

const renderChatPage = () =>
  render(
    <MemoryRouter initialEntries={["/chat/s1"]}>
      <Routes>
        <Route path="/chat/:sessionId" element={<ChatPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  toolsButton.shown = true;
  useAuthStore.setState({ accessGrants: null });
  server.use(
    http.get("*/v1/chat/sessions", () => HttpResponse.json([session])),
    http.get("*/v1/projects", () =>
      HttpResponse.json([wireProject("p1", "IBD"), wireProject("p2", "pQTL network")]),
    ),
    http.get("*/v1/projects/:projectId/sessions", () => HttpResponse.json([session])),
    http.get("*/v1/chat/sessions/:sessionId", () =>
      HttpResponse.json({ ...session, is_owner: true, shared: false, messages: [] }),
    ),
  );
});

describe("ChatPage conversation actions and info menu", () => {
  it("puts Move to… beside Share and lists the other projects", async () => {
    renderChatPage();

    const share = await screen.findByRole("button", { name: "Share" });
    const moveTo = await screen.findByRole("button", { name: MOVE_TO });
    expect(moveTo).toHaveTextContent("Move to…");
    // Share sits in the popover-anchor span; both sit in the title row
    expect(moveTo.parentElement).toBe(share.parentElement?.parentElement);

    fireEvent.click(moveTo);
    expect(await screen.findByRole("menuitem", { name: "pQTL network" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "IBD" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "No project" })).toBeInTheDocument();
  });

  it("offers Tools in the info menu unless the build hides it", async () => {
    renderChatPage();
    await screen.findByRole("button", { name: "Share" });
    openInfoMenu();
    expect(screen.getByRole("menuitem", { name: TOOLS })).toBeInTheDocument();
  });

  it("leaves Tools out of the info menu when the build says so", async () => {
    toolsButton.shown = false;
    renderChatPage();
    await screen.findByRole("button", { name: "Share" });
    openInfoMenu();
    expect(screen.getByRole("menuitem", { name: "Datasets" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: TOOLS })).not.toBeInTheDocument();
  });

  it("has no access-grant entry unless the server configured one for this admin", async () => {
    renderChatPage();
    await screen.findByRole("button", { name: "Share" });
    openInfoMenu();
    expect(screen.getByRole("menuitem", { name: "Datasets" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: GRANT })).not.toBeInTheDocument();
  });

  it("shows the configured access-grant entry after Tables, bold so it stands out", async () => {
    useAuthStore.setState({ accessGrants: { label: "ASHG special", expiresAt: "2026-10-25T03:59:59+00:00" } });
    renderChatPage();
    await screen.findByRole("button", { name: "Share" });
    openInfoMenu();
    const grant = screen.getByRole("menuitem", { name: GRANT });
    expect(grant).toHaveTextContent("ASHG special");
    expect(getComputedStyle(screen.getByText("ASHG special")).fontWeight).toBe("600");
    const tables = screen.getByRole("menuitem", { name: /Database tables$/ });
    expect(getComputedStyle(screen.getByText("Tables")).fontWeight).not.toBe("600");
    expect(tables.compareDocumentPosition(grant) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
