import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { http, HttpResponse } from "msw";
import { useEffect, useState } from "react";

import { server } from "../../test/msw/server";
import { useLastChatStore } from "../../store/store.lastChat";
import ChatPage from "./ChatPage";
import { chatDrafts } from "./chatDrafts";

// a composer with LLMChat's draft contract: starts from initialInput, reports every change, and
// empties itself before it asks for the session
vi.mock("./LLMChat", () => ({
  LLMChat: ({
    initialInput,
    onDraftChange,
    onEnsureSession,
  }: {
    initialInput?: string;
    onDraftChange?: (text: string, attachments: never[]) => void;
    onEnsureSession?: () => Promise<string | null>;
  }) => {
    const [text, setText] = useState(initialInput ?? "");
    useEffect(() => onDraftChange?.(text, []), [text, onDraftChange]);
    const send = () => {
      setText("");
      void onEnsureSession?.();
    };
    return (
      <>
        <input aria-label="composer" value={text} onChange={(e) => setText(e.target.value)} />
        <button onClick={send}>send</button>
      </>
    );
  },
}));
vi.mock("../page/McpTokenDialog", () => ({ default: () => null }));
vi.mock("./DatasetsDialog", () => ({ DatasetsDialog: () => null }));
vi.mock("./ToolsDialog", () => ({ ToolsDialog: () => null }));
vi.mock("./FeedbackDialog", () => ({ FeedbackDialog: () => null }));
vi.mock("./AboutDialog", () => ({ AboutDialog: () => null }));
vi.mock("./MemoryDialog", () => ({ MemoryDialog: () => null }));
vi.mock("./schemaApi", () => ({ useSchema: () => ({ data: undefined }) }));
vi.mock("./SchemaDrawer", () => ({ SchemaDrawer: () => null }));

const now = "2026-12-16T00:00:00Z";
const session = { id: "s1", title: "APOE and lipids", created_at: now, updated_at: now, project_id: null };

beforeEach(() => {
  chatDrafts.clear();
  useLastChatStore.setState({ sessionId: null });
  server.use(
    http.get("*/v1/chat/sessions", () => HttpResponse.json([session])),
    http.get("*/v1/projects", () => HttpResponse.json([])),
    http.get("*/v1/chat/sessions/:sessionId", ({ params }) =>
      HttpResponse.json({ ...session, id: params.sessionId, is_owner: true, shared: false, messages: [] }),
    ),
    http.post("*/v1/chat/sessions", () => HttpResponse.json({ ...session, id: "s-new", title: null })),
  );
});

const BackToChat = () => {
  const id = useLastChatStore((s) => s.sessionId);
  return <Link to={id ? `/chat/${id}` : "/"}>back to chat</Link>;
};

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<ChatPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/:sessionId" element={<ChatPage />} />
        <Route path="/anno" element={<BackToChat />} />
      </Routes>
    </MemoryRouter>,
  );

const composer = () => screen.findByRole("textbox", { name: "composer" });
const type = async (text: string) => fireEvent.change(await composer(), { target: { value: text } });
const annoAndBack = async () => {
  fireEvent.click(screen.getByRole("link", { name: "Anno" }));
  fireEvent.click(await screen.findByRole("link", { name: "back to chat" }));
};

describe("ChatPage drafts across pages", () => {
  it("keeps the draft of a saved conversation", async () => {
    renderAt("/chat/s1");
    await screen.findByRole("button", { name: "Share" });
    await type("half a question");
    await annoAndBack();
    await screen.findByRole("button", { name: "Share" });
    expect(await composer()).toHaveValue("half a question");
  });

  it("keeps the draft of a new chat", async () => {
    renderAt("/");
    await type("first words");
    await annoAndBack();
    expect(await composer()).toHaveValue("first words");
  });

  it("keeps a follow-up typed in a chat that was saved on its first message, and only there", async () => {
    renderAt("/");
    await type("question");
    fireEvent.click(screen.getByRole("button", { name: "send" }));
    await waitFor(() => expect(useLastChatStore.getState().sessionId).toBe("s-new"));
    await type("follow-up");
    expect([...chatDrafts.keys()]).toEqual(["s-new"]);
    await annoAndBack();
    await screen.findByRole("button", { name: "Share" });
    expect(await composer()).toHaveValue("follow-up");
  });

  it("keeps nothing of a secret chat", async () => {
    renderAt("/");
    fireEvent.click(await screen.findByRole("button", { name: "Secret Chat" }));
    await type("private");
    expect(chatDrafts.size).toBe(0);
  });
});
