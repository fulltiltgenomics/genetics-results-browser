import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useNavigate } from "react-router";
import { Box, Typography, CircularProgress, Button, Chip, IconButton, Menu, MenuItem, Popover, Alert, Skeleton, Tooltip, useMediaQuery, useTheme } from "@mui/material";
import { Add as AddIcon, VisibilityOffOutlined as SecretIcon, Share as ShareIcon, LinkOff as LinkOffIcon, ForkRight as ForkRightIcon, FileDownload as FileDownloadIcon, Star as StarIcon, StarBorder as StarBorderIcon, DriveFileMove as DriveFileMoveIcon } from "@mui/icons-material";
import finnGenieLogo from "../../assets/finngenie-leonardo-gemini-2.5-flash-recraft-vectorized-claude-cropped.svg";
import { APP_NAME } from "../../config/appName";
import { AppShell } from "../page/AppShell";
import { chatDrafts } from "./chatDrafts";
import { ConversationBar, type ConversationAction } from "./ConversationBar";
import { LLMChat } from "./LLMChat";
import { ChatHistorySidebar } from "./ChatHistorySidebar";
import {
  listSessions,
  createSession,
  getSession,
  deleteSession,
  saveMessage,
  generateTitle,
  renameSession,
  getAttachment,
  uploadAttachment,
  shareSession,
  forkSession,
  pinSession,
  moveSession,
  type ChatSession,
  type SessionDetail,
  type ChatMessageRecord,
} from "./chatHistoryApi";
import type { ChatMessage, FileAttachment, PendingAttachment } from "./chat.types";
import { useProjects } from "./useProjects";
import { useWrapped } from "./wrappedApi";
import { WrappedSection } from "./WrappedSection";
import { MemoryDialog } from "./MemoryDialog";
import { exportChatAsHtml, exportChatAsMarkdown } from "./exportChat";
import { useChatSeedStore } from "../../store/store.chatSeed";
import { useLastChatStore } from "../../store/store.lastChat";
import { useChatOptionsStore } from "./useChatOptions";
import { useInstructionSetsStore } from "./useInstructionSets";

/**
 * Standalone chat page: the conversation, with the history in the app shell's sidebar.
 */
const ChatPage = () => {
  const { sessionId: urlSessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const theme = useTheme();
  // where the sidebar is a drawer, and New Chat with it
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  // where Fork needs its short label and the room New Chat takes
  const isPhone = useMediaQuery(theme.breakpoints.down("sm"));
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [currentMessageCount, setCurrentMessageCount] = useState(0);
  // messages with attachment previews loaded
  const [loadedMessages, setLoadedMessages] = useState<ChatMessage[] | undefined>(undefined);

  const [isSecretChat, setIsSecretChat] = useState(false);
  // client-only conversation id for secret chats: never persisted, sent purely so
  // distinct secret conversations can be counted from logs (like normal sessionId)
  const [secretSessionId, setSecretSessionId] = useState<string | null>(null);
  const [exportMenuAnchor, setExportMenuAnchor] = useState<HTMLElement | null>(null);
  const wrapped = useWrapped();
  const { projects, create: createProject, rename: renameProject, remove: removeProject, reload: reloadProjects } = useProjects();
  // the project of the conversation in view, so the sidebar keeps its section open and a move
  // or a project deletion can follow it. Neither creation path reads it: a new chat is unfiled
  // unless started from a section "+", or opening an old filed chat would silently decide where
  // the next New Chat lands
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(null);
  // the sidebar's "Project memory" item; null keeps the dialog closed
  const [memoryProjectId, setMemoryProjectId] = useState<string | null>(null);
  const [topMoveAnchorEl, setTopMoveAnchorEl] = useState<HTMLElement | null>(null);
  const [sharedAnchor, setSharedAnchor] = useState<HTMLElement | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);

  // track current messages for saving
  const currentMessagesRef = useRef<ChatMessage[]>([]);
  const savedMessageIds = useRef<Set<string>>(new Set());
  // track if we just created a new session (to skip loading)
  const isNewSession = useRef(false);
  // track session created inline (during first exchange) to avoid remounting LLMChat
  const inlineSessionIdRef = useRef<string | null>(null);
  // a chat the sidebar created eagerly (New Chat, or "+" in a project) so it could show it
  // at once; if the user leaves it before a message exists it is deleted again, or every
  // mis-click would leave an empty "New Chat" behind in the project
  const eagerSessionIdRef = useRef<string | null>(null);
  // stable key for LLMChat - only changes when user explicitly switches sessions
  const [chatKey, setChatKey] = useState<string>("new");
  const applyChatOptions = useChatOptionsStore((s) => s.applyFromConversation);
  const resetChatOptions = useChatOptionsStore((s) => s.resetToDefaults);
  const applyInstructionSet = useInstructionSetsStore((s) => s.applyFromConversation);
  const resetInstructionSet = useInstructionSetsStore((s) => s.resetToDefault);

  // consume a pending chat seed once on committed mount (annotation -> chat hand-off). consuming in
  // a useEffect rather than a useState initializer is deliberate: React may speculatively render/
  // discard a tree (lazy routes, concurrent rendering), and a render-phase consume would clear the
  // store on a discarded mount, losing the seed. the effect runs only on the committed mount; the
  // store clear inside consumeChatSeed keeps it one-shot so it can't reappear on later navigation.
  // the seed is meant for the very first chat after the hand-off only; ChatPage (and this state)
  // survives intra-page navigation since /chat and /chat/:id share one instance, so every handler
  // that bumps chatKey (remounting LLMChat) clears seedInput to avoid re-prefilling unrelated chats.
  const [seedInput, setSeedInput] = useState<string | undefined>(undefined);
  useEffect(() => {
    setSeedInput(useChatSeedStore.getState().consumeChatSeed());
  }, []);

  // unsent drafts are keyed by conversation, so switching between them, or to another page and back,
  // doesn't lose what the user typed. by the session rather than by chatKey, which stays "new" for a
  // chat that was saved on its first message. secret chats are excluded so their drafts leave no trace
  const draftKey = isSecretChat ? null : (activeSessionId ?? "new");
  const handleDraftChange = useCallback(
    (text: string, attachments: PendingAttachment[]) => {
      if (!draftKey) return;
      if (!text && attachments.length === 0) {
        chatDrafts.delete(draftKey);
      } else {
        chatDrafts.set(draftKey, { text, attachments });
      }
    },
    [draftKey],
  );
  // reading the map during render is safe here: it only matters at LLMChat mount time, and every
  // mount comes with a render of this component
  const storedDraft = draftKey ? chatDrafts.get(draftKey) : undefined;

  // load sessions on mount
  useEffect(() => {
    loadSessions();
  }, []);

  // load session from URL param on mount
  const urlSessionLoadedRef = useRef(false);
  useEffect(() => {
    if (urlSessionId && !urlSessionLoadedRef.current) {
      urlSessionLoadedRef.current = true;
      handleSelectSession(urlSessionId);
    }
  }, [urlSessionId]);

  const setLastChat = useLastChatStore((s) => s.setSessionId);
  useEffect(() => setLastChat(activeSessionId), [activeSessionId, setLastChat]);

  const loadSessions = async () => {
    try {
      const data = await listSessions();
      setSessions(data);
    } catch (err) {
      console.error("Failed to load sessions:", err);
    } finally {
      setLoading(false);
    }
  };

  // load session detail when active session changes
  useEffect(() => {
    if (activeSessionId) {
      // skip loading if we just created this session (it's empty)
      if (isNewSession.current) {
        isNewSession.current = false;
        setActiveSession({
          id: activeSessionId,
          title: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          rating: undefined,
          comment: undefined,
          phenotypeCode: undefined,
          isOwner: true,
          shared: false,
          messages: [],
        });
      } else if (inlineSessionIdRef.current === activeSessionId) {
        // inline creation during first exchange - session already set, don't reload
        // ref is cleared in handleNewChat/handleSelectSession when user explicitly switches
      } else if (activeSession?.id === activeSessionId) {
        // session already loaded, skip
      } else {
        loadSessionDetail(activeSessionId);
      }
    } else {
      setActiveSession(null);
      currentMessagesRef.current = [];
      savedMessageIds.current = new Set();
    }
  }, [activeSessionId, activeSession?.id]);

  // reapply the options a conversation was last held under. the last message wins rather than the
  // first: a conversation the user switched to detailed halfway through reopens as detailed, which
  // is what its most recent answers reflect. assistant rows carry the same values as the user turn
  // that produced them, so no role filter is needed
  const applyConversationOptions = (messages: ChatMessageRecord[]) => {
    const last = messages[messages.length - 1];
    // a session created but never sent to has nothing to reapply. treating it as a conversation
    // would pin the controls to whatever is on screen and block the user's stored default from
    // landing when the settings fetch resolves after this
    if (!last) {
      resetToUserDefaults();
      return;
    }
    applyChatOptions({
      verbosity: last.verbosity,
      literatureBackend: last.literatureBackend,
      toolProfile: last.toolProfile,
    });
    applyInstructionSet(last.instructionSetId);
  };

  // a new chat starts from what the user last chose, not from whatever the conversation they were
  // just reading happened to use
  const resetToUserDefaults = () => {
    resetChatOptions();
    resetInstructionSet();
  };

  const loadSessionDetail = async (sessionId: string) => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      const data = await getSession(sessionId);
      savedMessageIds.current = new Set(data.messages.map((m) => m.id));

      // prepare loaded messages before showing LLMChat so it mounts with correct data
      const converted = convertMessages(data.messages);
      const hasAttachments = converted.some((m) => m.attachments && m.attachments.length > 0);
      const ready = hasAttachments ? await loadAttachmentPreviews(sessionId, converted) : converted;

      setActiveSession(data);
      // on a deep link or a refresh the session list has not resolved yet, so the detail is the
      // only place the conversation's project can come from
      setCurrentProjectId(data.projectId ?? null);
      setLoadedMessages(ready);
      applyConversationOptions(data.messages);
    } catch (err) {
      console.error("Failed to load session:", err);
      setSessionError("Chat not found or not shared with you");
      setActiveSessionId(null);
    } finally {
      setSessionLoading(false);
    }
  };

  /** delete the eagerly created chat the user is leaving if nothing was ever said in it.
   * `keep` is the chat being navigated to, so re-selecting the same row is not a leave. */
  const discardEmptyEagerSession = (keep?: string) => {
    const id = eagerSessionIdRef.current;
    if (!id || id === keep) return;
    eagerSessionIdRef.current = null;
    if (savedMessageIds.current.size > 0 || currentMessagesRef.current.length > 0) return;
    setSessions((prev) => prev.filter((s) => s.id !== id));
    deleteSession(id)
      .then(() => reloadProjects())
      .catch((err) => console.error("Failed to discard empty chat:", err));
  };

  const handleNewChat = async (projectId: string | null = null) => {
    discardEmptyEagerSession();
    setCurrentProjectId(projectId);
    setIsSecretChat(false);
    setSeedInput(undefined);
    resetToUserDefaults();
    try {
      const session = await createSession(undefined, projectId ?? undefined);
      setSessions((prev) => [{ ...session, preview: undefined, rating: undefined }, ...prev]);
      eagerSessionIdRef.current = session.id;
      isNewSession.current = true;
      inlineSessionIdRef.current = null;
      // clear stale messages before chatKey change triggers LLMChat remount
      setLoadedMessages(undefined);
      setActiveSession({
        id: session.id,
        title: null,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        rating: undefined,
        comment: undefined,
        phenotypeCode: undefined,
        isOwner: true,
        shared: false,
        messages: [],
      });
      setActiveSessionId(session.id);
      setChatKey(session.id);
      savedMessageIds.current = new Set();
      navigate(`/chat/${session.id}`, { replace: true });
      void reloadProjects();
    } catch (err) {
      console.error("Failed to create session:", err);
    }
  };

  // reset to a blank, not-yet-persisted new chat at root; the session is created
  // lazily on the first message (see handleFirstExchange), so the URL stays "/"
  const handleGoHome = () => {
    discardEmptyEagerSession();
    setIsSecretChat(false);
    setCurrentProjectId(null);
    setSessionError(null);
    resetToUserDefaults();
    inlineSessionIdRef.current = null;
    isNewSession.current = false;
    setLoadedMessages(undefined);
    setActiveSession(null);
    setActiveSessionId(null);
    setChatKey(`new-${Date.now()}`);
    savedMessageIds.current = new Set();
    currentMessagesRef.current = [];
    navigate("/");
  };

  const handleNewSecretChat = () => {
    discardEmptyEagerSession();
    setIsSecretChat(true);
    setSeedInput(undefined);
    resetToUserDefaults();
    setActiveSessionId(null);
    setActiveSession(null);
    setSecretSessionId(crypto.randomUUID());
    setChatKey(`secret-${Date.now()}`);
    savedMessageIds.current = new Set();
    currentMessagesRef.current = [];
    navigate("/chat", { replace: true });
  };

  const handleSelectSession = (sessionId: string) => {
    discardEmptyEagerSession(sessionId);
    setIsSecretChat(false);
    setCurrentProjectId(sessions.find((s) => s.id === sessionId)?.projectId ?? null);
    setSeedInput(undefined);
    setSessionError(null);
    inlineSessionIdRef.current = null;
    setLoadedMessages(undefined);
    setActiveSessionId(sessionId);
    setChatKey(sessionId);
    navigate(`/chat/${sessionId}`, { replace: true });
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteSession(sessionId);
      if (eagerSessionIdRef.current === sessionId) eagerSessionIdRef.current = null;
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
      }
      void reloadProjects();
    } catch (err) {
      console.error("Failed to delete session:", err);
    }
  };

  // convert data URL to File for upload
  const dataUrlToFile = (dataUrl: string, fileName: string, mimeType: string): File => {
    const arr = dataUrl.split(",");
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], fileName, { type: mimeType });
  };

  // save a single message to backend
  const saveMessageToBackend = useCallback(
    async (
      sessionId: string,
      msg: ChatMessage,
      literatureBackend?: string | null,
      toolProfile?: string | null,
      instructionSetId?: string | null,
      verbosity?: string | null,
    ) => {
      const hasContent = msg.content.trim();
      const hasAttachments = msg.attachments && msg.attachments.length > 0;
      if (!hasContent && !hasAttachments) return;

      let uploadedAttachments: FileAttachment[] | undefined;

      // for user messages with attachments, upload files and store metadata in contentJson
      let contentJson = msg.contentJson;
      if (msg.role === "user" && hasAttachments) {
        // upload every attachment type, not just images: the upload is what produces the
        // attachment_id a data file's [File: ...] block carries, and the model reads the
        // file only through that id
        uploadedAttachments = await Promise.all(
          msg.attachments!.map(async (a) => {
            if (a.serverId) return a;
            // images are re-derived from the preview data URL; data files carry the
            // original File so Excel is uploaded as Excel, not as its parsed TSV
            const file =
              a.type === "image" && a.previewUrl
                ? dataUrlToFile(a.previewUrl, a.name, a.mimeType)
                : a.file;
            if (!file) return a;
            try {
              const uploaded = await uploadAttachment(sessionId, file);
              return { ...a, serverId: uploaded.id, status: "uploaded" as const };
            } catch (err) {
              console.error("Failed to upload attachment:", err);
              return a;
            }
          }),
        );

        const attachmentMeta = uploadedAttachments.map((a) => ({
          id: a.id,
          name: a.name,
          size: a.size,
          type: a.type,
          mimeType: a.mimeType,
          serverId: a.serverId,
          status: a.status,
          preview: a.preview,
        }));
        contentJson = JSON.stringify({ attachments: attachmentMeta });
      }

      try {
        await saveMessage(sessionId, msg.id, msg.role, msg.content, contentJson, literatureBackend, toolProfile, msg.toolResultsJson, instructionSetId, verbosity);
      } catch (err) {
        console.error("Failed to save message:", err);
      }
      return uploadedAttachments;
    },
    [],
  );

  const handleMessagesChange = useCallback((messages: ChatMessage[]) => {
    currentMessagesRef.current = messages;
    setCurrentMessageCount(messages.length);
  }, []);

  // the question goes into history before the turn runs, so it is there whatever happens to
  // this tab afterwards; the answer is written by the server under the id LLMChat minted
  const handleUserMessage = useCallback(
    async (
      userMessage: ChatMessage,
      sessionId: string | null,
      literatureBackend?: string | null,
      toolProfile?: string | null,
      instructionSetId?: string | null,
      verbosity?: string | null,
    ) => {
      if (isSecretChat || !sessionId) return;
      if (savedMessageIds.current.has(userMessage.id)) return;
      const uploaded = await saveMessageToBackend(sessionId, userMessage, literatureBackend, toolProfile, instructionSetId, verbosity);
      savedMessageIds.current.add(userMessage.id);
      return uploaded;
    },
    [saveMessageToBackend, isSecretChat],
  );

  // the server no longer holds a turn LLMChat was attached to; its message is in history by
  // now, so the conversation is reloaded from there. A new key remounts LLMChat with it
  const handleResumeUnavailable = () => {
    const sessionId = activeSessionId ?? inlineSessionIdRef.current;
    if (!sessionId) return;
    void loadSessionDetail(sessionId).then(() => setChatKey(`${sessionId}-${Date.now()}`));
  };

  // called when a turn's stream ends. The assistant message is the server's to write; this
  // only covers a user message whose send-time save failed and marks the answer as saved
  const handleStreamingComplete = useCallback(
    async (
      userMessage: ChatMessage,
      assistantMessage: ChatMessage,
      messageContent?: any[] | null,
      literatureBackend?: string | null,
      toolProfile?: string | null,
      toolResults?: any[] | null,
      instructionSetId?: string | null,
      verbosity?: string | null,
    ) => {
      if (isSecretChat) return;
      console.log("[handleStreamingComplete] literatureBackend:", literatureBackend, "toolProfile:", toolProfile, "instructionSetId:", instructionSetId);
      if (!activeSessionId) return;

      const hasUserContent = userMessage.content.trim();
      const hasUserAttachments = userMessage.attachments && userMessage.attachments.length > 0;
      if (!savedMessageIds.current.has(userMessage.id) && (hasUserContent || hasUserAttachments)) {
        await saveMessageToBackend(activeSessionId, userMessage, literatureBackend, toolProfile, instructionSetId, verbosity);
        savedMessageIds.current.add(userMessage.id);
      }

      if (assistantMessage.content.trim()) {
        savedMessageIds.current.add(assistantMessage.id);
      }
    },
    [activeSessionId, saveMessageToBackend, isSecretChat],
  );

  /**
   * The session id for a turn, created on demand.
   *
   * Called by LLMChat BEFORE the request goes out. It used to run after the exchange
   * instead, which meant the first turn of an inline-started chat was sent with
   * `session_id: null` — and `run_analysis` refuses a turn with no session, because that id
   * becomes the `sid` claim of the per-execution sandbox credential and is what scopes the
   * execution's artifacts and audit records to a conversation
   * (genetics-results-suite-vda). Every other tool worked, so the only symptom was the
   * agent saying it had no authenticated session when asked to plot.
   *
   * Idempotent through `inlineSessionIdRef`: a second call before React has re-rendered
   * with the new `activeSessionId` returns the same id rather than creating another row.
   */
  const ensureSession = useCallback(async (): Promise<string | null> => {
    if (isSecretChat) return secretSessionId;
    const existing = activeSessionId ?? inlineSessionIdRef.current;
    if (existing) return existing;

    const session = await createSession();

    // adopt the id WITHOUT a chatKey change, which would remount LLMChat mid-send
    inlineSessionIdRef.current = session.id;
    // from here on the composer reports its draft under the session
    chatDrafts.delete("new");
    setActiveSession({
      id: session.id,
      title: null,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      rating: undefined,
      comment: undefined,
      phenotypeCode: undefined,
      isOwner: true,
      shared: false,
      messages: [],
    });
    setSessions((prev) => [{ ...session, preview: undefined, rating: undefined }, ...prev]);
    setActiveSessionId(session.id);
    // prevent the URL useEffect from treating this as a fresh navigation
    urlSessionLoadedRef.current = true;
    navigate(`/chat/${session.id}`, { replace: true });
    return session.id;
  }, [activeSessionId, isSecretChat, secretSessionId, navigate]);

  // called after first exchange completes - saves the initial messages
  const handleFirstExchange = useCallback(
    async (
      literatureBackend?: string | null,
      toolProfile?: string | null,
      instructionSetId?: string | null,
      verbosity?: string | null,
    ) => {
      if (isSecretChat) return;
      console.log("[handleFirstExchange] literatureBackend:", literatureBackend, "toolProfile:", toolProfile, "instructionSetId:", instructionSetId);
      // `ensureSession` ran before the turn was sent, so one exists. The ref is read as well
      // as the state because the state may not have re-rendered this callback yet.
      let sessionIdToUse = activeSessionId ?? inlineSessionIdRef.current;

      // a turn whose session creation failed still streamed and answered; it simply has
      // nowhere to be saved
      if (!sessionIdToUse) {
        try {
          sessionIdToUse = await ensureSession();
        } catch (err) {
          console.error("Failed to create session:", err);
          return;
        }
        if (!sessionIdToUse) return;
      }

      // a user message whose send-time save did not happen. Assistant messages are the
      // server's to write, and a second writer here would race its rendering of the turn
      const messages = currentMessagesRef.current;
      for (const msg of messages) {
        if (msg.role === "assistant") continue;
        const hasContent = msg.content.trim();
        const hasAttachments = msg.attachments && msg.attachments.length > 0;
        if ((hasContent || hasAttachments) && !savedMessageIds.current.has(msg.id)) {
          await saveMessageToBackend(sessionIdToUse, msg, literatureBackend, toolProfile, instructionSetId, verbosity);
          savedMessageIds.current.add(msg.id);
        }
      }

      // update session preview
      const firstUserMsg = messages.find((m) => m.role === "user");
      if (firstUserMsg) {
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionIdToUse
              ? {
                  ...s,
                  updatedAt: new Date().toISOString(),
                  preview: s.title ? undefined : firstUserMsg.content.slice(0, 80),
                }
              : s,
          ),
        );
      }

      // generate title
      try {
        const title = await generateTitle(sessionIdToUse);
        setActiveSession((prev) => (prev ? { ...prev, title } : null));
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionIdToUse ? { ...s, title, preview: undefined } : s)),
        );
      } catch (err) {
        console.error("Failed to generate title:", err);
      }
    },
    [activeSessionId, saveMessageToBackend, isSecretChat, ensureSession],
  );

  const handleExportChat = (format: "html" | "markdown") => {
    setExportMenuAnchor(null);
    const messages = currentMessagesRef.current;
    if (messages.length === 0) return;
    const title = activeSession?.title || "chat";
    if (format === "html") {
      exportChatAsHtml(messages, title);
    } else {
      exportChatAsMarkdown(messages, title);
    }
  };

  const handleShare = async (anchor: HTMLElement) => {
    if (!activeSessionId) return;
    try {
      await shareSession(activeSessionId, true);
      setActiveSession((prev) => (prev ? { ...prev, shared: true } : null));
      await navigator.clipboard.writeText(window.location.href);
      setSharedAnchor(anchor);
      setTimeout(() => setSharedAnchor(null), 3000);
    } catch (err) {
      console.error("Failed to share session:", err);
    }
  };

  const handleUnshare = async () => {
    if (!activeSessionId) return;
    try {
      await shareSession(activeSessionId, false);
      setActiveSession((prev) => (prev ? { ...prev, shared: false } : null));
    } catch (err) {
      console.error("Failed to unshare session:", err);
    }
  };

  const handleFork = async () => {
    if (!activeSessionId) return;
    setSeedInput(undefined);
    try {
      const newSession = await forkSession(activeSessionId);
      setSessions((prev) => [{ ...newSession, preview: undefined, rating: undefined }, ...prev]);
      navigate(`/chat/${newSession.id}`);
      setActiveSessionId(newSession.id);
      setChatKey(newSession.id);
    } catch (err) {
      console.error("Failed to fork session:", err);
    }
  };

  // pin state lives on the session-list entry, not on SessionDetail (the backend only adds
  // `pinned` to the list response), so read and update it there rather than on activeSession
  const activeSessionPinned = sessions.find((s) => s.id === activeSessionId)?.pinned ?? false;

  const handleTogglePinSession = async (sessionId: string, wasPinned: boolean) => {
    const next = !wasPinned;
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, pinned: next } : s)));
    try {
      await pinSession(sessionId, next);
    } catch (err) {
      console.error("Failed to update pin:", err);
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, pinned: wasPinned } : s)));
      // rethrown so the sidebar can undo the same flip in its per-project cache, which the
      // session list above does not cover
      throw err;
    }
  };

  // rejects on failure: the field that asked stays open and shows why
  const handleRenameSession = async (sessionId: string, title: string) => {
    await renameSession(sessionId, title);
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, title, preview: undefined } : s)),
    );
    setActiveSession((prev) => (prev?.id === sessionId ? { ...prev, title } : prev));
  };

  // the loaded detail wins over the session list, which is capped at 50 and may not have
  // resolved at all on a deep link; it is only trusted while it describes the open conversation
  const activeSessionProjectId =
    (activeSession?.id === activeSessionId ? activeSession?.projectId : undefined) ??
    sessions.find((s) => s.id === activeSessionId)?.projectId ??
    null;

  // `previousProjectId` is the caller's: the sidebar shows rows past the session list's 50-item
  // cap out of its own per-project cache, and rolling those back off the list alone unfiles them
  const handleMoveSession = async (
    sessionId: string,
    projectId: string | null,
    previousProjectId?: string | null,
  ) => {
    const listed = sessions.find((s) => s.id === sessionId);
    const previous =
      previousProjectId !== undefined
        ? previousProjectId
        : (listed?.projectId ??
          (activeSession?.id === sessionId ? (activeSession.projectId ?? null) : null));
    const applyProject = (value: string | null) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, projectId: value } : s)),
      );
      setActiveSession((prev) => (prev?.id === sessionId ? { ...prev, projectId: value } : prev));
      if (sessionId === activeSessionId) setCurrentProjectId(value);
    };
    applyProject(projectId);
    try {
      await moveSession(sessionId, projectId);
      void reloadProjects();
    } catch (err) {
      console.error("Failed to move conversation:", err);
      applyProject(previous);
    }
  };

  // rejects on failure: the sidebar's dialog is where the user finds out
  const handleDeleteProject = async (projectId: string, withSessions: boolean) => {
    const openChatWasFiledHere = activeSessionProjectId === projectId;
    await removeProject(projectId, withSessions);
    if (withSessions && openChatWasFiledHere) {
      // the conversation on screen was deleted with the project; there is nothing to go back to
      handleGoHome();
    } else if (openChatWasFiledHere) {
      // the chat stays, unfiled: leaving the id on the detail hands the memory chip and the
      // next digest a project that no longer exists
      setActiveSession((prev) =>
        prev && prev.projectId === projectId ? { ...prev, projectId: null } : prev,
      );
    }
    if (currentProjectId === projectId) setCurrentProjectId(null);
    // the kept chats come back unfiled, and the deleted ones are gone: either way the
    // session list on screen is now wrong
    await loadSessions();
  };

  const handleTogglePin = () => {
    if (!activeSessionId) return;
    // already logged and rolled back inside; this caller has nothing left to do with the failure
    void handleTogglePinSession(activeSessionId, activeSessionPinned).catch(() => {});
  };

  // convert backend messages to frontend format, restoring attachments from contentJson
  const convertMessages = (messages: ChatMessageRecord[]): ChatMessage[] => {
    return messages.map((m) => {
      let attachments: FileAttachment[] | undefined;

      // for user messages, check if contentJson contains attachment metadata
      if (m.role === "user" && m.contentJson) {
        try {
          const parsed = JSON.parse(m.contentJson);
          if (parsed.attachments && Array.isArray(parsed.attachments)) {
            attachments = parsed.attachments;
          }
        } catch {
          // contentJson is not our attachment format, ignore
        }
      }

      return {
        id: m.id,
        role: m.role as "user" | "assistant",
        content: m.content,
        createdAt: m.createdAt,
        contentJson: m.contentJson,
        toolResultsJson: m.toolResultsJson,
        verbosity: m.verbosity,
        instructionSetId: m.instructionSetId,
        attachments,
      };
    });
  };

  // restore image previews from the server. A data file needs nothing fetched: its preview
  // is in the message metadata, and a message saved before previews were persisted replays
  // its reference header alone, which the model can still read the file through
  const loadAttachmentPreviews = useCallback(
    async (sessionId: string, messages: ChatMessage[]): Promise<ChatMessage[]> => {
      const updatedMessages = await Promise.all(
        messages.map(async (msg) => {
          if (!msg.attachments || msg.attachments.length === 0) return msg;

          const updatedAttachments = await Promise.all(
            msg.attachments.map(async (att) => {
              // only fetch if it's an image with serverId but no previewUrl
              if (att.type === "image" && att.serverId && !att.previewUrl) {
                try {
                  const blob = await getAttachment(sessionId, att.serverId);
                  const previewUrl = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onloadend = () => resolve(reader.result as string);
                    reader.onerror = reject;
                    reader.readAsDataURL(blob);
                  });
                  return { ...att, previewUrl };
                } catch (err) {
                  console.error("Failed to load attachment preview:", err);
                  return att;
                }
              }
              return att;
            }),
          );

          return { ...msg, attachments: updatedAttachments };
        }),
      );
      return updatedMessages;
    },
    [],
  );

  // load attachment previews when session changes
  useEffect(() => {
    if (!activeSession) {
      setLoadedMessages(undefined);
      return;
    }

    const messages = convertMessages(activeSession.messages);
    const hasAttachments = messages.some((m) => m.attachments && m.attachments.length > 0);

    if (!hasAttachments) {
      setLoadedMessages(messages);
      return;
    }

    // load attachment previews asynchronously
    loadAttachmentPreviews(activeSession.id, messages).then(setLoadedMessages);
  }, [activeSession, loadAttachmentPreviews]);

  const isOwnChat = Boolean(activeSession?.isOwner && activeSessionId && !isSecretChat);
  const canMove = isOwnChat && projects.length > 0;
  const canExport = currentMessageCount > 0;
  const inConversation = isSecretChat || Boolean(activeSessionId);
  const conversationActions: ConversationAction[] = [
    // a pin only holds a conversation in its project's memory window, so an unfiled
    // conversation offers none
    ...(isOwnChat && activeSession?.projectId
      ? [
          activeSessionPinned
            ? {
                id: "pin",
                label: "unpin",
                tooltip: "Kept in project memory",
                icon: <StarIcon fontSize="small" />,
                onClick: handleTogglePin,
              }
            : {
                id: "pin",
                label: "pin",
                tooltip: "Keep in project memory",
                icon: <StarBorderIcon fontSize="small" />,
                onClick: handleTogglePin,
              },
        ]
      : []),
    ...(isOwnChat
      ? [
          activeSession?.shared
            ? {
                id: "share",
                label: "Unshare",
                tooltip: "Stop sharing this conversation",
                icon: <LinkOffIcon fontSize="small" />,
                onClick: handleUnshare,
              }
            : {
                id: "share",
                label: "Share",
                tooltip: "Share: copy a link to this conversation",
                icon: <ShareIcon fontSize="small" />,
                onClick: handleShare,
              },
        ]
      : []),
    ...(canExport
      ? [
          {
            id: "export",
            label: "Export",
            tooltip: "Export as HTML or Markdown",
            icon: <FileDownloadIcon fontSize="small" />,
            onClick: setExportMenuAnchor,
          },
        ]
      : []),
    ...(canMove
      ? [
          {
            id: "move",
            label: "Move to…",
            tooltip: "File this conversation in a project",
            icon: <DriveFileMoveIcon fontSize="small" />,
            onClick: setTopMoveAnchorEl,
          },
        ]
      : []),
  ];

  const topBar = (
    <>
      {sessionLoading ? (
        <Skeleton width={220} />
      ) : (
        <ConversationBar
          // an open rename field belongs to the conversation it was opened on
          key={activeSessionId ?? "none"}
          rename={
            isOwnChat && activeSessionId
              ? {
                  initial: activeSession?.title ?? "",
                  onSubmit: (title) => handleRenameSession(activeSessionId, title),
                }
              : undefined
          }
          title={
            isSecretChat
              ? "Secret Chat"
              : inConversation
                ? activeSession?.title || "New conversation"
                : APP_NAME
          }
          secret={isSecretChat}
          actions={conversationActions}
        />
      )}
      {activeSession && !activeSession.isOwner && (
        <Tooltip title="This is a shared chat. You are viewing it in read-only mode.">
          <Chip label="Read-only" color="info" variant="outlined" size="small" tabIndex={0} />
        </Tooltip>
      )}
      <Box sx={{ flex: 1 }} />
      {activeSession && !activeSession.isOwner && (
        <Button
          size="small"
          variant="contained"
          disableElevation
          startIcon={<ForkRightIcon />}
          onClick={handleFork}
          sx={{ textTransform: "none", flexShrink: 0 }}>
          {isPhone ? "Fork" : "Fork to continue"}
        </Button>
      )}
      {/* on a phone Fork takes this room; New Chat is in the drawer */}
      {isMobile && inConversation && !(isPhone && activeSession && !activeSession.isOwner) && (
        <IconButton aria-label="New chat" onClick={() => void handleNewChat()}>
          <AddIcon />
        </IconButton>
      )}
    </>
  );

  return (
    <AppShell
      kind="chat"
      onHome={handleGoHome}
      topBar={topBar}
      topBarOnDesktop={inConversation}
      railActions={[
        { label: "New Chat", icon: <AddIcon fontSize="small" />, onClick: () => void handleNewChat() },
        { label: "Secret Chat", icon: <SecretIcon fontSize="small" />, onClick: handleNewSecretChat },
      ]}
      sidebar={({ nav, onNavigate }) => (
        <ChatHistorySidebar
          nav={nav}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={handleSelectSession}
          onNewChat={handleNewChat}
          onNewSecretChat={handleNewSecretChat}
          onDeleteSession={handleDeleteSession}
          onTogglePinSession={handleTogglePinSession}
          loading={loading}
          onAfterSelect={onNavigate}
          projects={projects}
          currentProjectId={currentProjectId}
          onNewChatInProject={(projectId) => handleNewChat(projectId)}
          onCreateProject={createProject}
          onRenameProject={renameProject}
          onRenameSession={handleRenameSession}
          onDeleteProject={handleDeleteProject}
          onMoveSession={handleMoveSession}
          onOpenProjectMemory={setMemoryProjectId}
        />
      )}>
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {sessionError ? (
          <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Alert severity="warning">{sessionError}</Alert>
          </Box>
        ) : sessionLoading ? (
          <Box sx={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <CircularProgress />
          </Box>
        ) : (
          <LLMChat
            key={chatKey}
            sessionId={isSecretChat ? secretSessionId : activeSessionId}
            initialMessages={isSecretChat ? undefined : loadedMessages}
            onMessagesChange={handleMessagesChange}
            onEnsureSession={ensureSession}
            onUserMessage={handleUserMessage}
            onFirstExchange={handleFirstExchange}
            onStreamingComplete={handleStreamingComplete}
            activeTurn={isSecretChat ? null : activeSession?.activeTurn ?? null}
            onResumeUnavailable={handleResumeUnavailable}
            onNewChat={() =>
              isSecretChat ? handleNewSecretChat() : void handleNewChat(activeSessionProjectId)
            }
            placeholder="Ask about phenotypes, genes, variants..."
            height="100%"
            exampleQuestions={[
              "What do we know about the effects of rs200317762?",
              "What schizophrenia data do we have?",
              "Summarize findings on antimycotics use in FinnGen.",
              "How many unique fine-mapped protective loss-of-function variants do we have in FinnGen with PIP > 0.05, MAF < 0.05, p-value < 1e-10 and what phenotypes are they associated to?",
              "We've found that the variant chr2:9521321:A:G (ADAM17) confers risk to IBD. Does this variant colocalize with any molecular QTLs (eQTL, pQTL) that might indicate the function of this variant and what process might be implicated?",
            ]}
            frontPageHeader={
              <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 1.5 }}>
                <Box component="img" src={finnGenieLogo} alt="" sx={{ height: 52 }} />
                <Typography variant="h5" component="h1">
                  {APP_NAME}
                </Typography>
              </Box>
            }
            frontPageExtra={wrapped && !isSecretChat ? <WrappedSection wrapped={wrapped} /> : undefined}
            isSecretChat={isSecretChat}
            projectId={isSecretChat ? null : activeSessionProjectId}
            readOnly={activeSession ? !activeSession.isOwner : false}
            initialInput={seedInput ?? storedDraft?.text}
            initialAttachments={storedDraft?.attachments}
            onDraftChange={handleDraftChange}
          />
        )}
      </Box>

      <Menu
        anchorEl={exportMenuAnchor}
        open={Boolean(exportMenuAnchor)}
        onClose={() => setExportMenuAnchor(null)}
      >
        <MenuItem onClick={() => handleExportChat("html")}>As HTML</MenuItem>
        <MenuItem onClick={() => handleExportChat("markdown")}>As Markdown</MenuItem>
      </Menu>
      <Menu
        anchorEl={topMoveAnchorEl}
        open={Boolean(topMoveAnchorEl)}
        onClose={() => setTopMoveAnchorEl(null)}
      >
        {projects
          .filter((p) => p.id !== activeSessionProjectId)
          .map((p) => (
            <MenuItem
              key={p.id}
              onClick={() => {
                setTopMoveAnchorEl(null);
                if (activeSessionId) void handleMoveSession(activeSessionId, p.id);
              }}
            >
              {p.name}
            </MenuItem>
          ))}
        {activeSessionProjectId && (
          <MenuItem
            onClick={() => {
              setTopMoveAnchorEl(null);
              if (activeSessionId) void handleMoveSession(activeSessionId, null);
            }}
          >
            No project
          </MenuItem>
        )}
      </Menu>
      <MemoryDialog
        open={Boolean(memoryProjectId)}
        onClose={() => setMemoryProjectId(null)}
        projectId={memoryProjectId}
      />
      <Popover
        open={Boolean(sharedAnchor)}
        anchorEl={sharedAnchor}
        onClose={() => setSharedAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        disableAutoFocus
        disableEnforceFocus
      >
        <Alert severity="success" sx={{ py: 0.5 }}>
          Chat URL copied to clipboard — share it with others!
        </Alert>
      </Popover>
    </AppShell>
  );
};

export default ChatPage;
