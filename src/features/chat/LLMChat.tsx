import {
  Box,
  Paper,
  InputBase,
  ButtonBase,
  Popover,
  useMediaQuery,
  Button,
  Typography,
  CircularProgress,
  LinearProgress,
  Alert,
  IconButton,
  useTheme,
  Fab,
  Chip,
  RadioGroup,
  Radio,
  Switch,
  FormControlLabel,
  Tooltip,
  Select,
  MenuItem,
  Divider,
} from "@mui/material";
import {
  ArrowUpward as SendIcon,
  Stop as StopIcon,
  PlayArrow as ContinueIcon,
  Refresh as RefreshIcon,
  ExpandMore as ExpandMoreIcon,
  KeyboardArrowDown as ArrowDownIcon,
  AttachFile as AttachFileIcon,
  Tune as TuneIcon,
  InfoOutlined as InfoIcon,
  Psychology as PsychologyIcon,
} from "@mui/icons-material";
import React, { useRef, useEffect, useState, useCallback, useMemo } from "react";
import type { PluggableList } from "unified";
import { fetchEventSource } from "@microsoft/fetch-event-source";
import type { ChatMessage, LLMChatProps, LiteratureBackend, Verbosity, PendingAttachment, FileAttachment, ContextUsage } from "./chat.types";

/** what one turn has produced so far, however many connections it took to receive it */
interface TurnRun {
  assistantMsgId: string;
  content: string;
  messageContent: any[] | null;
  toolResults: any[] | null;
  receivedDone: boolean;
  usedMemory: boolean;
  streamError: string | null;
  /** the server said the turn was stopped; end-of-stream is then final, not a lost connection */
  cancelled: boolean;
  /** some connection to this turn has opened, so the turn exists server-side */
  opened: boolean;
  /** the SSE id of the last event applied; the server replays from the one after it */
  lastSeq: number;
}

interface TurnRequest {
  url: string;
  method: "GET" | "POST";
  body?: string;
}

const newTurnRun = (assistantMsgId: string): TurnRun => ({
  assistantMsgId,
  content: "",
  messageContent: null,
  toolResults: null,
  receivedDone: false,
  usedMemory: false,
  streamError: null,
  cancelled: false,
  opened: false,
  lastSeq: -1,
});

/** a fetch that failed at the transport level — the tab woke up, the network went — as opposed
 *  to a response the server actually sent. fetch rejects these with a TypeError */
const isConnectionFailure = (err: unknown): boolean => err instanceof TypeError;

/** a stream that goes quiet this long is treated as dead: the turn is cancelled server-side */
const INACTIVITY_MS = 90_000;

/** the waits between reattach attempts after the connection to a running turn was lost. A
 *  sleeping laptop wakes into the first ones; a chat-backend deploy (one pod, Recreate) is
 *  covered by the tail, and a turn evicted meanwhile answers 404, which ends the loop */
const RESUME_DELAYS_MS = [0, 2_000, 5_000, 10_000, 20_000, 30_000, 30_000, 30_000];

const abortError = () => new DOMException("aborted", "AbortError");

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
import InstructionsDialog from "./InstructionsDialog";
import MemoryDialog from "./MemoryDialog";
import { useInstructionSetsStore } from "./useInstructionSets";
import { useChatOptionsStore } from "./useChatOptions";
import { APP_NAME } from "../../config/appName";
import { SHOW_TOOLS_CONTROL } from "../../config/showToolsControl";
import { PendingAttachments, MessageAttachments } from "./FileAttachments";
import {
  dataFileSizeError,
  getAttachmentType,
  isValidAttachmentType,
  richTextError,
} from "./chatHistoryApi";
import { excelFileToTsv } from "./excelToTsv";
import { fileReferenceBlock, readFilePreview } from "./fileReference";
import { stripImageMarkers } from "./imageMarker";
import { encodeFileMarker, stripFileMarkers } from "./fileMarker";
import { useSchema } from "./schemaApi";
import { linkifyViewsPlugin } from "./linkifyViews";
import { MessageContent } from "./MessageContent";
import { encodeToolCallMarker, withToolCallOutcome } from "./toolCallMarker";
import { encodeMcpAppMarker, stripMcpAppMarkers } from "./mcpAppMarker";
import { cancelTurn, turnEventsUrl, TurnGoneError } from "./turnsApi";
import { isLoginRequired, LOGIN_REQUIRED_HEADER } from "../auth/loginRequired";

// hardcoded fallback used until useSchema() resolves; mirrors known views in genetics-results-db
const FALLBACK_VIEW_NAMES = [
  "credible_sets_v",
  "colocalization_v",
  "coloc_credsets_v",
  "exome_variant_results_v",
  "gene_burden_results_v",
];

// sentinel option value: opens the management dialog instead of changing the selection
const MANAGE_INSTRUCTIONS_VALUE = "__manage__";

// one option per row, labels in a fixed-width column so every control starts at the same x
const OPTION_LABEL_WIDTH = { xs: "100%", sm: 148 };

// answers get the width their tables need; their prose is held to a readable line by PROSE_WIDTH
const COLUMN_WIDTH = 1160;
const PROSE_WIDTH = "48rem";
const COLUMN_PADDING = { xs: 1.5, md: 3 };

const DISCLAIMER =
  `${APP_NAME} is an AI tool intended to assist exploration, not replace expert judgment. It may ` +
  "generate incorrect or misleading information. Always validate findings against authoritative " +
  "sources before use in research.";
const DISCLAIMER_SHORT = `${APP_NAME} is an AI tool and can be wrong. Always validate findings before use in research.`;

const OptionRow = ({
  label,
  tooltip,
  children,
}: {
  label: string;
  tooltip: React.ReactNode;
  children: React.ReactNode;
}) => (
  <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", columnGap: 1, minHeight: 36 }}>
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.5,
        width: OPTION_LABEL_WIDTH,
        flexShrink: 0,
      }}>
      <Tooltip title={tooltip} arrow placement="top">
        <InfoIcon sx={{ fontSize: 16, color: "text.secondary", cursor: "help" }} />
      </Tooltip>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
    </Box>
    {children}
  </Box>
);

// compact radios: MUI's default FormControlLabel margins are sized for standalone form fields
const optionRadioSx = {
  ml: 0,
  mr: 1.5,
  "& .MuiRadio-root": { p: 0.375 },
  "& .MuiFormControlLabel-label": { fontSize: "0.875rem" },
};

// context-window thresholds, as a share of the model's window from the last `usage` event.
// Measured over four months of production: 4% of sessions passed half the window and 1.4%
// passed 90%, and those six took a fifth of all spend; the two that overflowed were refused
// outright. The warning is advice, the refusal is the one hard stop, and both say why:
// a bigger context makes every answer slower, dearer and less accurate
const CONTEXT_WARN_PERCENT = 50;
const CONTEXT_BLOCK_PERCENT = 90;

// per-message limits (mirror the backend MAX_MESSAGE_CHARS / MAX_ATTACHMENTS_PER_MESSAGE)
const MAX_MESSAGE_CHARS = 50000;
const MAX_ATTACHMENTS_PER_MESSAGE = 10;

/**
 * Reusable LLM chat component with SSE streaming.
 * Supports session persistence via callbacks.
 */
export const LLMChat = ({
  projectId,
  placeholder = "Ask a question...",
  height = "calc(100dvh - 300px)",
  sessionId,
  initialMessages,
  onEnsureSession,
  onMessagesChange,
  onFirstExchange,
  onStreamingComplete,
  exampleQuestions,
  frontPageHeader,
  frontPageExtra,
  isSecretChat,
  readOnly,
  initialInput,
  initialAttachments,
  onDraftChange,
  onUserMessage,
  activeTurn,
  onResumeUnavailable,
  onNewChat,
}: LLMChatProps) => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const isShort = useMediaQuery("(max-height: 500px)");
  // a line under the input costs a small screen too much; there the disclaimer ends the content
  const disclaimerInContent = isMobile || isShort;
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  // seed the draft from initialInput (annotation-side hand-off) without auto-sending. the parent
  // (ChatPage) resolves the seed asynchronously after mount, so cover both cases: the useState
  // initializer handles a seed already present at mount, and the effect below handles a seed that
  // arrives a tick later. seededInputRef makes seeding strictly one-shot so a re-render with the same
  // initialInput won't overwrite the draft again (it does not protect against typing that races the
  // initial async seed within the first tick).
  const [input, setInput] = useState(initialInput ?? "");
  const seededInputRef = useRef(false);
  useEffect(() => {
    if (!seededInputRef.current && initialInput) {
      seededInputRef.current = true;
      setInput(initialInput);
    }
  }, [initialInput]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // driven by the backend's thinking keepalive, so a reasoning pause between tool
  // calls is visible rather than looking like a stall
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isTimeoutAbortRef = useRef(false);
  // the turn the Stop button and the inactivity timer cancel server-side
  const currentTurnIdRef = useRef<string | null>(null);
  const [shouldAutoScroll, setShouldAutoScroll] = useState(true);
  // shared stores, not component state: these survive the remount ChatPage does on every
  // conversation switch, so the stored default still applies to a message sent right after one
  const literatureBackend = useChatOptionsStore((s) => s.literatureBackend);
  const setLiteratureBackend = useChatOptionsStore((s) => s.setLiteratureBackend);
  const toolProfile = useChatOptionsStore((s) => s.toolProfile);
  const setToolProfile = useChatOptionsStore((s) => s.setToolProfile);
  // what the server said the selected profile resolves to, once it has said anything. undefined
  // while unasked or unanswerable, so an unreachable backend just shows no count
  const toolProfileCheck = useChatOptionsStore((s) => s.profileChecks[s.toolProfile]);
  const verbosity = useChatOptionsStore((s) => s.verbosity);
  const setVerbosity = useChatOptionsStore((s) => s.setVerbosity);
  const loadChatOptions = useChatOptionsStore((s) => s.load);
  const instructionSets = useInstructionSetsStore((s) => s.sets);
  const instructionSetId = useInstructionSetsStore((s) => s.selectedId);
  const loadInstructionSets = useInstructionSetsStore((s) => s.load);
  const selectInstructionSet = useInstructionSetsStore((s) => s.select);
  const [instructionsDialogOpen, setInstructionsDialogOpen] = useState(false);
  const [memoryDialogOpen, setMemoryDialogOpen] = useState(false);
  // name carried by the session's one "memory" SSE event, for the chip's "used <project>
  // memory" label. The event fires at most once per session, so component state (rather
  // than a per-message field) is enough — every message in a mount shares one project.
  const [memoryProjectName, setMemoryProjectName] = useState<string | null>(null);
  const [optionsAnchor, setOptionsAnchor] = useState<HTMLElement | null>(null);
  const closeOptions = () => setOptionsAnchor(null);
  // keyed off the id, not the looked-up set: the list and the stored selection load together but the
  // name can be momentarily unresolved, and claiming "no instructions" while one is selected would
  // misreport what the next message actually sends
  const instructionsSummary = instructionSetId
    ? (instructionSets.find((s) => s.id === instructionSetId)?.name ?? "instructions")
    : "no instructions";
  const hasTriggeredFirstExchange = useRef(false);
  // unlike initialInput, initialAttachments needs no async-seed effect: the parent restores drafts
  // synchronously from a ref when remounting on conversation switch
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>(
    initialAttachments ?? [],
  );
  const [wasStopped, setWasStopped] = useState(false);

  // report the unsent draft so the parent can restore it after a conversation-switch remount.
  // also fires when the draft empties on send, correctly clearing the stored draft
  useEffect(() => {
    onDraftChange?.(input, pendingAttachments);
  }, [input, pendingAttachments, onDraftChange]);
  const [isDragging, setIsDragging] = useState(false);
  const [contextUsage, setContextUsage] = useState<ContextUsage | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragCounterRef = useRef(0);

  const chatUrl = import.meta.env.VITE_CHAT_URL;

  // build the rehype plugin list for assistant markdown so view names become clickable links
  // that open the SchemaDrawer via the existing #schema/<view> hash route
  const { data: schemaData } = useSchema();
  const messageRehypePlugins = useMemo<PluggableList>(() => {
    const names = schemaData?.tables.map((t) => t.name) ?? FALLBACK_VIEW_NAMES;
    return [linkifyViewsPlugin(names)];
  }, [schemaData]);

  useEffect(() => {
    void loadInstructionSets();
  }, [loadInstructionSets]);

  useEffect(() => {
    void loadChatOptions();
  }, [loadChatOptions]);

  const handleInstructionSetChange = useCallback(
    (value: string) => {
      if (value === MANAGE_INSTRUCTIONS_VALUE) {
        setInstructionsDialogOpen(true);
        return;
      }
      selectInstructionSet(value === "" ? null : value);
    },
    [selectInstructionSet],
  );

  // track the last session ID to detect actual session switches
  const lastSessionIdRef = useRef<string | null | undefined>(undefined);

  // load initial messages only on mount or when explicitly switching sessions
  // (not when sessionId changes from null to a new ID during inline session creation)
  useEffect(() => {
    const prevSessionId = lastSessionIdRef.current;
    const isFirstMount = prevSessionId === undefined;
    const isSessionSwitch =
      prevSessionId !== undefined && prevSessionId !== null && sessionId !== prevSessionId;

    lastSessionIdRef.current = sessionId;

    // only load initial messages on first mount or when switching between existing sessions
    if (isFirstMount) {
      if (initialMessages && initialMessages.length > 0) {
        setMessages(initialMessages);
        hasTriggeredFirstExchange.current = true;
      }
      // don't clear on first mount - let the component start empty naturally
    } else if (isSessionSwitch) {
      // switching to a different session - load its messages
      if (initialMessages && initialMessages.length > 0) {
        setMessages(initialMessages);
        hasTriggeredFirstExchange.current = true;
      } else {
        setMessages([]);
        hasTriggeredFirstExchange.current = false;
      }
      setContextUsage(null);
    }
    // neither case means the session was created inline (null -> id): keep existing messages
  }, [initialMessages, sessionId]);

  // notify parent when messages change
  useEffect(() => {
    onMessagesChange?.(messages);
  }, [messages, onMessagesChange]);

  const handleScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const { scrollTop, scrollHeight, clientHeight } = container;
    const isAtBottom = scrollHeight - scrollTop - clientHeight < 50;
    setShouldAutoScroll(isAtBottom);
  }, []);

  useEffect(() => {
    if (shouldAutoScroll) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, shouldAutoScroll]);

  const scrollToBottom = () => {
    setShouldAutoScroll(true);
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const createImagePreview = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  const processFiles = useCallback(async (files: FileList | File[]) => {
    const validFiles: PendingAttachment[] = [];

    for (const file of Array.from(files)) {
      if (!isValidAttachmentType(file.type, file.name)) {
        setError(`Unsupported file type: ${file.name}. Supported: images, TSV, CSV, TXT, Excel`);
        continue;
      }

      const attachmentType = getAttachmentType(file.type, file.name);

      const rtfError = await richTextError(file, attachmentType);
      if (rtfError) {
        setError(rtfError);
        continue;
      }

      // Excel is measured on its TSV conversion, as the backend measures its TSV sidecar,
      // because the TSV is what the sandbox receives; the same conversion yields its preview.
      // A workbook that fails to parse here is left for the upload to judge
      let deliveredBytes = file.size;
      let excelTsv: string | undefined;
      if (attachmentType === "excel") {
        try {
          excelTsv = await excelFileToTsv(file);
          deliveredBytes = new Blob([excelTsv]).size;
        } catch {
          // fall through with the raw size
        }
      }
      const sizeError = dataFileSizeError(attachmentType, file.name, deliveredBytes);
      if (sizeError) {
        setError(sizeError);
        continue;
      }

      let preview: string | undefined;
      if (attachmentType !== "image" && (attachmentType !== "excel" || excelTsv !== undefined)) {
        try {
          preview = await readFilePreview(file, attachmentType, excelTsv);
        } catch {
          // the send path retries
        }
      }

      let previewUrl: string | undefined;

      if (attachmentType === "image") {
        try {
          previewUrl = await createImagePreview(file);
        } catch {
          // preview failed, continue without it
        }
      }

      validFiles.push({
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        type: attachmentType,
        mimeType: file.type,
        previewUrl,
        preview,
        status: "pending",
        file,
      });
    }

    if (validFiles.length > 0) {
      setPendingAttachments((prev) => [...prev, ...validFiles]);
    }
  }, []);

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer.types.includes("Files")) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounterRef.current = 0;
      setIsDragging(false);

      const files = e.dataTransfer.files;
      if (files.length > 0) {
        processFiles(files);
      }
    },
    [processFiles]
  );

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        processFiles(files);
      }
      // reset input so same file can be selected again
      e.target.value = "";
    },
    [processFiles]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (isLoading) return;

      const items = e.clipboardData?.items;
      if (!items) return;

      const imageFiles: File[] = [];
      let hasText = false;

      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          // a clipboard can offer an image flavour with nothing in it; attached, it is a
          // zero-byte image the model's API refuses on this turn and every replay of it
          if (file && file.size > 0) {
            const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
            const renamed = new File([file], `pasted-image-${timestamp}.png`, {
              type: file.type,
            });
            imageFiles.push(renamed);
          }
        } else if (item.type === "text/plain") {
          hasText = true;
        }
      }

      if (imageFiles.length > 0) {
        // only prevent default when paste is exclusively images
        if (!hasText) {
          e.preventDefault();
        }
        processFiles(imageFiles);
      }
    },
    [isLoading, processFiles]
  );

  const removeAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  /** apply one SSE event to the turn and to what is on screen */
  const applyTurnEvent = useCallback(
    (run: TurnRun, event: { id?: string; data: string }) => {
      if (event.id !== undefined && event.id !== "") {
        const seq = Number(event.id);
        if (Number.isFinite(seq)) run.lastSeq = seq;
      }
      if (!event.data || event.data.trim() === "") return;
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return; // ignore unparseable SSE chunks
      }
      const assistantMsgId = run.assistantMsgId;
      const showContent = () => {
        const newContent = run.content;
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, content: newContent } : m))
        );
      };
      if (data.type === "thinking") {
        // reasoning keepalive: carries no content, so it only drives the indicator
        setIsThinking(true);
      } else if (data.type === "content" && data.content) {
        setIsThinking(false);
        run.content += data.content;
        showContent();
      } else if (data.type === "image") {
        // store image as a special marker that we'll render separately
        const imageFormat = (data.image_format || "png").replace(/[^\w+.-]/g, "");
        // the marker is colon-delimited and `alt` is now an artifact FILE NAME, which
        // the sandbox permits colons and brackets in — an unescaped one would split the
        // marker and spill base64 into the transcript as prose
        const imageAlt = (data.image_alt || "Generated image").replace(/[:[\]]/g, " ");
        const imageData = data.image_data || "";
        run.content += `\n\n[IMAGE:${imageFormat}:${imageAlt}:${imageData}]\n\n`;
        showContent();
      } else if (data.type === "file" && data.file_data) {
        // a non-image artifact the analysis wrote, embedded in the text the same way an
        // image is so that it survives persistence and reload. Guarded on file_data
        // because a marker with an empty payload does not match the render path's
        // pattern and would spill into the transcript as prose
        const fileMarker = encodeFileMarker(data.file_mime, data.file_name, data.file_data);
        run.content += `\n\n${fileMarker}\n\n`;
        showContent();
      } else if (data.type === "tool_use" && data.name) {
        // a tool call, embedded in the text the same way an image is so that it
        // survives persistence and reload. Rendered collapsed by MessageContent
        setIsThinking(false);
        run.content += `\n\n${encodeToolCallMarker({
          id: data.id ?? "",
          name: data.name,
          input: data.input ?? {},
        })}\n\n`;
        showContent();
      } else if (data.type === "mcp_app" && data.tool && data.result) {
        // an external tool whose result its own server renders: embedded like an image so
        // the view comes back on reload, drawn by MessageContent in a sandboxed frame
        run.content += `\n\n${encodeMcpAppMarker({
          id: data.tool_use_id ?? "",
          tool: data.tool,
          input: data.input ?? {},
          result: data.result,
        })}\n\n`;
        showContent();
      } else if (data.type === "script_result" && data.tool_use_id) {
        // the outcome of a run_analysis that was already written into the content
        // above; rewrite that one marker so its summary line can show it
        run.content = withToolCallOutcome(run.content, data.tool_use_id, {
          ran: Boolean(data.ran),
          ok: Boolean(data.ok),
          status: typeof data.status === "string" ? data.status : "unknown",
          durationMs: typeof data.duration_ms === "number" ? data.duration_ms : null,
          exception: typeof data.exception === "string" ? data.exception : null,
        });
        showContent();
      } else if (data.type === "done") {
        run.receivedDone = true;
        run.messageContent = data.message_content || null;
        run.toolResults = data.tool_results || null;
      } else if (data.type === "usage") {
        // the newest reading wins: within a turn each iteration's is larger than the last,
        // and between turns the server may have cleared old tool results, so it can shrink
        setContextUsage(data as ContextUsage);
      } else if (data.type === "memory" && projectId) {
        // covers a memory event arriving for a session that isn't (or is no longer)
        // filed into a project. fires at most once per session, on the first turn
        // only. Guarded on projectId: an unfiled session gets no memory server-side,
        // so this is defense in depth, not the thing that actually prevents the chip
        // on unfiled chats.
        run.usedMemory = true;
        if (typeof data.project === "string") setMemoryProjectName(data.project);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, usedMemory: true } : m))
        );
      } else if (data.type === "cancelled") {
        run.cancelled = true;
      } else if (data.type === "error") {
        run.streamError = data.error || "A server error occurred";
      }
    },
    [projectId],
  );

  /** one connection's worth of a turn: the initial POST, or a reattach GET. Resolves when the
   *  server closes the stream, which is not necessarily when the turn is over */
  const streamTurn = useCallback(
    async (run: TurnRun, request: TurnRequest, signal: AbortSignal) => {
      let inactivityTimer: ReturnType<typeof setTimeout> | null = null;
      const resetInactivityTimer = () => {
        if (inactivityTimer) clearTimeout(inactivityTimer);
        inactivityTimer = setTimeout(() => {
          isTimeoutAbortRef.current = true;
          abortControllerRef.current?.abort();
          cancelTurn(run.assistantMsgId).catch((err) => console.error("Failed to stop the turn:", err));
        }, INACTIVITY_MS);
      };
      try {
        await fetchEventSource(request.url, {
          method: request.method,
          headers: request.body ? { "Content-Type": "application/json" } : {},
          credentials: "include",
          // the gateway answers an expired oauth2-proxy session with 401 and a marker header,
          // or, from a gateway that does not yet tell a fetch from a page load, with 302 ->
          // /oauth2/start. Followed, that redirect strips this POST's body — the message is
          // discarded and the SSO landing page resolves as a 200 text/html, which onopen could
          // only report as "HTTP 200". Kept opaque, it is recognisable as the expired session.
          redirect: "manual",
          body: request.body,
          signal,
          async onopen(response) {
            if (
              response.ok &&
              response.headers.get("content-type")?.includes("text/event-stream")
            ) {
              run.opened = true;
              resetInactivityTimer();
              return;
            }
            if (
              response.type === "opaqueredirect" ||
              response.status === 0 ||
              isLoginRequired(response.status, response.headers.get(LOGIN_REQUIRED_HEADER))
            ) {
              throw new Error(
                "Your sign-in expired before the message was sent. Reload the page, then send it again."
              );
            }
            if (request.method === "GET" && response.status === 404) {
              throw new TurnGoneError();
            }
            const contentType = response.headers.get("content-type");
            if (contentType?.includes("application/json")) {
              const errorData = await response.json();
              throw new Error(errorData.detail || errorData.error || `HTTP ${response.status}`);
            }
            // statusText is always "" over HTTP/2, so the status has to carry the message
            throw new Error(`HTTP ${response.status}${response.statusText ? `: ${response.statusText}` : ""}`);
          },
          onmessage(event) {
            resetInactivityTimer();
            applyTurnEvent(run, event);
          },
          onerror(err) {
            console.error("SSE error:", err);
            throw err;
          },
          openWhenHidden: true,
        });
      } finally {
        if (inactivityTimer) clearTimeout(inactivityTimer);
      }
    },
    [applyTurnEvent],
  );

  /** the connection went but the turn did not: reattach from the last event seen until the
   *  turn ends, the attempts run out, or the server no longer has it */
  const resumeTurn = useCallback(
    async (run: TurnRun, signal: AbortSignal) => {
      for (const delay of RESUME_DELAYS_MS) {
        await sleep(delay, signal);
        try {
          await streamTurn(
            run,
            { url: turnEventsUrl(run.assistantMsgId, run.lastSeq + 1), method: "GET" },
            signal,
          );
        } catch (err: any) {
          if (err?.name === "AbortError" || err instanceof TurnGoneError) throw err;
          console.warn("Reattaching to the turn failed, will retry:", err);
          continue;
        }
        if (run.receivedDone || run.streamError || run.cancelled) return;
      }
    },
    [streamTurn],
  );

  /** drive a turn to its end and settle what is on screen. `userMsg` is the question this
   *  turn answers when it was sent from here, null when reattaching to one already running */
  const runTurn = useCallback(
    async (
      run: TurnRun,
      first: TurnRequest,
      userMsg: ChatMessage | null,
      pendingAttachments?: PendingAttachment[],
      userMsgSaved = false,
    ) => {
      const assistantMsgId = run.assistantMsgId;
      const signal = abortControllerRef.current!.signal;
      isTimeoutAbortRef.current = false;
      const notifyComplete = (msg: ChatMessage) => {
        if (userMsg) {
          onStreamingComplete?.(userMsg, msg, run.messageContent, literatureBackend, toolProfile, run.toolResults, instructionSetId, verbosity);
        }
        if (!hasTriggeredFirstExchange.current) {
          hasTriggeredFirstExchange.current = true;
          onFirstExchange?.(literatureBackend, toolProfile, instructionSetId, verbosity);
        }
      };

      try {
        try {
          await streamTurn(run, first, signal);
        } catch (err: any) {
          if (err?.name === "AbortError" || err instanceof TurnGoneError) throw err;
          // a connection that drops mid-stream surfaces as a thrown network error, not as a
          // quiet end of stream — that is what a laptop waking up looks like. Only a response
          // the server actually sent before the stream opened (a 4xx, an expired sign-in) is
          // final here; anything after opening, or any transport failure, means reattach
          if (!run.opened && !isConnectionFailure(err)) throw err;
        }
        if (!run.receivedDone && !run.streamError && !run.cancelled) {
          await resumeTurn(run, signal);
        }

        // check for errors reported by the backend during streaming
        if (run.streamError) {
          throw new Error(run.streamError);
        }

        if (run.cancelled) {
          // stopped from elsewhere (another tab, or the server draining): the partial is
          // what there is, and it can be continued like a locally stopped turn
          if (run.content) {
            setWasStopped(true);
            notifyComplete({
              id: assistantMsgId,
              role: "assistant",
              content: run.content,
              usedMemory: run.usedMemory,
            });
          } else {
            setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content));
          }
          return;
        }

        // the connection was lost and could not be regained (connection dropped without "done")
        if (run.content && !run.receivedDone) {
          run.content += "\n\n---\n*Response may be incomplete — the connection was interrupted.*";
          const finalContent = run.content;
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, content: finalContent } : m))
          );
        }

        if (run.content) {
          const turnContentJson = run.messageContent ? JSON.stringify(run.messageContent) : null;
          const turnToolResultsJson = run.toolResults ? JSON.stringify(run.toolResults) : null;
          // the transcript keeps a plot's whole base64 inline in `content` (the [IMAGE:...]
          // marker), so a message replayed from `content` costs the model those bytes as
          // text on every later turn — measured at ~180k tokens per plotted turn, which
          // reached the model's context limit in six turns. contentJson is the same turn
          // without the image data, and the history builder prefers it
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, contentJson: turnContentJson, toolResultsJson: turnToolResultsJson }
                : m
            )
          );
          notifyComplete({
            id: assistantMsgId,
            role: "assistant",
            content: run.content,
            usedMemory: run.usedMemory,
          });
        }
      } catch (err: any) {
        if (err?.name === "AbortError") {
          if (isTimeoutAbortRef.current) {
            setError("Server stopped responding. Please try again.");
          }
          if (run.content) {
            // the server keeps the partial under this id; what is left to do here is the
            // bookkeeping and offering to continue
            notifyComplete({
              id: assistantMsgId,
              role: "assistant",
              content: run.content,
              usedMemory: run.usedMemory,
            });
            // a timed-out turn is resumable for the same reason a stopped one is
            setWasStopped(true);
          } else {
            // nothing to keep — drop the empty assistant placeholder
            setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content));
          }
          return;
        }
        if (err instanceof TurnGoneError && first.method === "POST" && !run.opened) {
          // the request never reached the server, and the reattach confirmed no turn was
          // started: nothing to recover, so report it and leave the question in place
          setError("Could not reach the server. Use retry to send the message again.");
          setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
          return;
        }
        if (err instanceof TurnGoneError) {
          // whatever the turn produced is in history now; a parent that keeps history
          // reloads it from there. Without one, what arrived is all there will be
          if (onResumeUnavailable) {
            onResumeUnavailable();
          } else if (run.content) {
            run.content += "\n\n---\n*Response may be incomplete — the connection was interrupted.*";
            const finalContent = run.content;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? { ...m, content: finalContent } : m))
            );
          } else {
            setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId));
          }
          return;
        }
        console.error("Chat error:", err);
        setError(err.message || "Failed to send message");
        if (run.content || !userMsg || userMsgSaved) {
          // the question is in history once saved, so it stays on screen too; only an empty
          // placeholder goes. Retry resends it
          setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content));
        } else {
          // the turn produced nothing, so take it back off the transcript and put it back in
          // the box, ready to resend. Leaving the user message in `messages` would show it
          // twice next to the restored draft and replay it in the retry's history. A draft
          // typed since the failure wins.
          setMessages((prev) =>
            prev.filter((m) => m.id !== assistantMsgId && m.id !== userMsg.id)
          );
          setInput((current) => (current.trim() ? current : userMsg.content));
          if (pendingAttachments && pendingAttachments.length > 0) {
            setPendingAttachments((current) => (current.length > 0 ? current : pendingAttachments));
          }
        }
      } finally {
        setIsLoading(false);
        setIsThinking(false);
      }
    },
    [
      streamTurn,
      resumeTurn,
      onStreamingComplete,
      onFirstExchange,
      onResumeUnavailable,
      literatureBackend,
      toolProfile,
      instructionSetId,
      verbosity,
    ],
  );

  // a turn the server was still running when this session was opened: show it streaming as
  // if it had been sent from here. Once per mount, and only when history does not already
  // hold its message (the turn finished between the session load and this render)
  const reattachedRef = useRef(false);
  useEffect(() => {
    if (!activeTurn || reattachedRef.current || readOnly) return;
    if ((initialMessages ?? []).some((m) => m.id === activeTurn.messageId)) return;
    reattachedRef.current = true;
    const messageId = activeTurn.messageId;
    const run = newTurnRun(messageId);
    currentTurnIdRef.current = messageId;
    setMessages((prev) => [...prev, { id: messageId, role: "assistant", content: "" }]);
    setIsLoading(true);
    setError(null);
    setWasStopped(false);
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    // the question this turn answers is the last one in history, for the completion callback
    const userMsg = [...(initialMessages ?? [])].reverse().find((m) => m.role === "user") ?? null;
    void runTurn(run, { url: turnEventsUrl(messageId, 0), method: "GET" }, userMsg);
  }, [activeTurn, initialMessages, readOnly, runTurn]);

  const sendMessage = useCallback(
    async (userMessage: string, attachments?: PendingAttachment[]) => {
      if ((!userMessage.trim() && (!attachments || attachments.length === 0)) || isLoading) return;

      // enforce per-message limits before sending (typed text only; attachments exempt)
      if (userMessage.length > MAX_MESSAGE_CHARS) {
        setError(
          `Message too long (${userMessage.length.toLocaleString()} characters, limit ${MAX_MESSAGE_CHARS.toLocaleString()}). For large data, attach a TSV/CSV file instead.`
        );
        return;
      }
      if (attachments && attachments.length > MAX_ATTACHMENTS_PER_MESSAGE) {
        setError(
          `Too many attachments (${attachments.length}, limit ${MAX_ATTACHMENTS_PER_MESSAGE} per message).`
        );
        return;
      }

      setWasStopped(false);

      // the preview is kept on the message so every later turn can resend it once the local
      // File is gone. An attachment that did not come through the picker has none yet
      const previews = new Map<string, string>();
      for (const att of attachments ?? []) {
        if (att.type === "image") continue;
        try {
          previews.set(att.id, att.preview ?? (await readFilePreview(att.file, att.type)));
        } catch {
          previews.set(att.id, "(failed to read)");
        }
      }

      // `file` is kept so the upload can send the original bytes, and is stripped before
      // serialization
      let messageAttachments: FileAttachment[] | undefined =
        attachments && attachments.length > 0
          ? attachments.map((a) => (a.type === "image" ? a : { ...a, preview: previews.get(a.id) }))
          : undefined;

      const userMsgId = crypto.randomUUID();
      const userMsg: ChatMessage = {
        id: userMsgId,
        role: "user",
        content: userMessage,
        attachments: messageAttachments,
      };
      setMessages((prev) => [...prev, userMsg]);
      setIsLoading(true);
      setError(null);
      setPendingAttachments([]);

      const assistantMsgId = crypto.randomUUID();
      // stamped from the send-time values, so the note under the label keeps saying what this turn
      // was actually produced under even if the user moves a control while it streams
      setMessages((prev) => [
        ...prev,
        { id: assistantMsgId, role: "assistant", content: "", verbosity, instructionSetId },
      ]);

      abortControllerRef.current?.abort();
      abortControllerRef.current = new AbortController();

      // build message history, using contentJson when available for full tool context
      // only a non-secret chat with a saver uploads, so elsewhere a file with no server id
      // was never meant to have one
      const keepsFiles = !!onUserMessage && !isSecretChat;
      const messageHistory = [
        ...messages
          .filter((m) => m.content.trim() !== "" || (m.attachments && m.attachments.length > 0))
          .flatMap((m) => {
            // for assistant messages, use contentJson for full message structure (tool calls etc)
            if (m.role === "assistant" && m.contentJson) {
              try {
                const parsed = JSON.parse(m.contentJson);
                const entries: any[] = [{ role: m.role, content: parsed }];
                // replay persisted tool results so resumed conversations carry the
                // actual tool data, not just the assistant's prose summary. The
                // synthetic user turn answers the assistant's tool_use blocks; the
                // backend pairs them by tool_use_id. Messages without toolResultsJson
                // (older conversations) emit only the assistant entry, and the server
                // strips the orphan tool_use blocks as before (backward compatible).
                if (m.toolResultsJson) {
                  try {
                    const toolResults = JSON.parse(m.toolResultsJson);
                    if (Array.isArray(toolResults) && toolResults.length > 0) {
                      entries.push({ role: "user", content: toolResults });
                    }
                  } catch {
                    // ignore malformed tool results; fall back to old behavior
                  }
                }
                return entries;
              } catch {
                // fall back to text content if parsing fails
              }
            }
            // for user messages with attachments, rebuild content with images and the
            // reference blocks of data files — replaying only the images would silently drop
            // an attached TSV/Excel from every turn after the one that first sent it
            if (m.role === "user" && m.attachments && m.attachments.length > 0) {
              const content: any[] = [];
              for (const att of m.attachments) {
                if (att.type === "image" && att.previewUrl) {
                  const base64Data = att.previewUrl.split(",")[1];
                  content.push({
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: att.mimeType || "image/png",
                      data: base64Data,
                    },
                  });
                } else if (att.type !== "image") {
                  content.push({ type: "text", text: fileReferenceBlock(att, keepsFiles) });
                }
              }
              if (m.content.trim()) {
                content.push({ type: "text", text: m.content });
              }
              return [{ role: m.role, content }];
            }
            // an assistant turn that ended without `done` (stopped, or the connection
            // dropped) has no contentJson, so it replays from `content` — where a plot's or
            // an artifact's whole base64 sits inside its marker. The model cannot read it and
            // is charged for it on every later turn, so the payload goes and the note stays.
            if (m.role === "assistant") {
              return [
                {
                  role: m.role,
                  content: stripMcpAppMarkers(stripFileMarkers(stripImageMarkers(m.content))),
                },
              ];
            }
            return [{ role: m.role, content: m.content }];
          }),
      ];

      // resolved BEFORE the request, not after the exchange: `session_id` becomes the `sid`
      // claim of the per-execution sandbox credential, and run_analysis fails closed without
      // one — so a chat whose session was created afterwards could not run code on its first
      // turn at all. A failure here is not fatal to the turn:
      // every other tool works without a session, so the turn proceeds unpersisted rather
      // than being refused.
      let turnSessionId = sessionId ?? null;
      if (!turnSessionId && onEnsureSession) {
        try {
          turnSessionId = await onEnsureSession();
        } catch (err) {
          console.error("Failed to establish a session for this turn:", err);
        }
      }

      // the question reaches history before the model is asked: a tab that dies mid-answer
      // then leaves it behind, and the answer the server writes has something to follow. A
      // failure is logged, not fatal — the turn runs either way
      let userMsgSaved = false;
      let turnUserMsg = userMsg;
      if (onUserMessage) {
        try {
          const uploaded = await onUserMessage(userMsg, turnSessionId, literatureBackend, toolProfile, instructionSetId, verbosity);
          userMsgSaved = turnSessionId !== null && !isSecretChat;
          if (uploaded) {
            // later turns replay from state, and need the server ids as much as this one
            messageAttachments = uploaded;
            turnUserMsg = { ...userMsg, attachments: uploaded };
            setMessages((prev) => prev.map((m) => (m.id === userMsgId ? turnUserMsg : m)));
          }
        } catch (err) {
          console.error("Failed to save the user message:", err);
        }
      }

      // build current user message content with attachments
      const userContent: any[] = [];

      // add attachments first (images as base64, data files as references)
      if (messageAttachments) {
        for (const attachment of messageAttachments) {
          if (attachment.type === "image" && attachment.previewUrl) {
            // for images, send as base64 image content
            const base64Data = attachment.previewUrl.split(",")[1];
            const mediaType = attachment.mimeType || "image/png";
            userContent.push({
              type: "image",
              source: {
                type: "base64",
                media_type: mediaType,
                data: base64Data,
              },
            });
          } else if (attachment.type !== "image") {
            userContent.push({ type: "text", text: fileReferenceBlock(attachment, keepsFiles) });
          }
        }
      }

      // add text content
      if (userMessage.trim()) {
        userContent.push({ type: "text", text: userMessage });
      }

      // add current message to history
      messageHistory.push({
        role: "user" as const,
        // a file block always goes as list content: the backend's per-block gate and its
        // attachments-per-message count skip string content, and the replay is a list too
        content: userContent.length === 1 && userContent[0].type === "text" && !userContent[0].text.startsWith("[File: ")
          ? userContent[0].text
          : userContent,
      });

      const run = newTurnRun(assistantMsgId);
      currentTurnIdRef.current = assistantMsgId;
      await runTurn(
        run,
        {
          url: `${chatUrl}/v1/chat`,
          method: "POST",
          body: JSON.stringify({
            messages: messageHistory,
            provider: "anthropic",
            enable_mcp: true,
            literature_backend: literatureBackend,
            tool_profile: toolProfile,
            verbosity,
            instruction_set_id: instructionSetId,
            secret: isSecretChat || false,
            session_id: turnSessionId,
            // the id the assistant message is saved under, partial content included, so the
            // turn's recorded cost joins to the message it produced
            message_id: assistantMsgId,
          }),
        },
        turnUserMsg,
        attachments,
        userMsgSaved,
      );
    },
    [
      messages,
      chatUrl,
      isLoading,
      // both are read when the turn resolves its session id. `sessionId` was previously
      // absent, so this callback held whatever it was when `messages` last changed — which
      // happened to be every turn, making the staleness invisible rather than absent
      sessionId,
      onEnsureSession,
      onUserMessage,
      isSecretChat,
      runTurn,
      literatureBackend,
      toolProfile,
      verbosity,
      instructionSetId,
    ]
  );

  const handleStop = () => {
    setWasStopped(true);
    abortControllerRef.current?.abort();
    // hanging up no longer stops anything: the run outlives its connections by design
    if (currentTurnIdRef.current) {
      cancelTurn(currentTurnIdRef.current).catch((err) => console.error("Failed to stop the turn:", err));
    }
  };

  const handleContinue = () => {
    setWasStopped(false);
    sendMessage("continue");
  };

  const contextPercent = contextUsage?.context_percent ?? 0;
  const contextBlocked = contextPercent >= CONTEXT_BLOCK_PERCENT;
  const contextWarning = contextPercent >= CONTEXT_WARN_PERCENT;
  const canSend = (!!input.trim() || pendingAttachments.length > 0) && !contextBlocked;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    sendMessage(input, pendingAttachments.length > 0 ? pendingAttachments : undefined);
    setInput("");
  };

  const handleRetry = () => {
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    if (lastUserMsg) {
      setMessages((prev) => {
        const newMessages = [...prev];
        if (newMessages.length > 0 && newMessages[newMessages.length - 1].role === "assistant") {
          newMessages.pop();
        }
        if (newMessages.length > 0 && newMessages[newMessages.length - 1].role === "user") {
          newMessages.pop();
        }
        return newMessages;
      });
      sendMessage(lastUserMsg.content);
    }
  };

  const markdownStyles = {
    // a bare URL or a long token is one unbreakable word; without this it runs past the
    // message column (DepMap's Data Explorer links carry the whole plot spec in the query)
    overflowWrap: "anywhere",
    "& > p, & > ul, & > ol, & > blockquote": { maxWidth: PROSE_WIDTH },
    "& > :first-of-type": { mt: 0 },
    "& > :last-child": { mb: 0 },
    "& p": { margin: "0.5em 0" },
    "& pre": {
      bgcolor: theme.palette.mode === "dark" ? "grey.800" : "grey.100",
      p: 1,
      borderRadius: 1,
      overflow: "auto",
    },
    "& code": {
      bgcolor: theme.palette.mode === "dark" ? "grey.800" : "grey.100",
      px: 0.5,
      borderRadius: 0.5,
    },
    "& pre code": { px: 0 },
    "& a.schema-link": {
      color: theme.palette.primary.main,
      textDecoration: "underline",
      textDecorationStyle: "dotted",
      cursor: "pointer",
      "&:hover": {
        textDecorationStyle: "solid",
      },
    },
    "& ul, & ol": { pl: 2 },
    "& table": {
      borderCollapse: "collapse",
      width: "100%",
      "& th, & td": {
        border: `1px solid ${theme.palette.divider}`,
        p: 1,
        textAlign: "left",
        // "anywhere" would let a narrow screen squeeze the columns to a letter each
        overflowWrap: "break-word",
      },
      "& th": {
        bgcolor: theme.palette.mode === "dark" ? "grey.800" : "grey.100",
      },
    },
    "& img": {
      maxWidth: "100%",
      height: "auto",
      borderRadius: 1,
      my: 2,
      display: "block",
      border: `1px solid ${theme.palette.divider}`,
    },
  };

  // reads the message's own stamp rather than the selector: returning to an old chat should show
  // what each answer was actually produced under, including turns from before the user switched
  const messageNote = (message: ChatMessage) => {
    const parts: string[] = [];
    if (message.verbosity === "brief" || message.verbosity === "detailed") {
      parts.push(message.verbosity);
    }
    // an archived set is gone from the list but still named by the messages it shaped; naming it
    // would need a lookup the client cannot do, and saying nothing beats saying the wrong thing
    const set = instructionSets.find((s) => s.id === message.instructionSetId);
    if (set) parts.push(set.name);
    return parts.join(" · ");
  };

  const hasMessages = messages.length > 0;

  // rendered by both branches below: a failed first turn is handed back to the input box and
  // taken off the transcript, so the empty state is exactly where the error has to be legible
  const errorBanner = error && (
    <Alert severity="error" sx={{ mb: 2 }}>
      {error}
      {/* retry resends the last user message; with none on the transcript the turn is back
          in the input box and Send is the retry */}
      {messages.some((m) => m.role === "user") && (
        <IconButton size="small" onClick={handleRetry} sx={{ ml: 1 }}>
          <RefreshIcon fontSize="small" />
        </IconButton>
      )}
    </Alert>
  );

  const contextNotice = contextWarning && (
    <Alert
      severity={contextBlocked ? "error" : "warning"}
      action={
        onNewChat && (
          <Button color="inherit" size="small" onClick={() => onNewChat()}>
            Start a new chat
          </Button>
        )
      }>
      {contextBlocked
        ? `This conversation has reached ${Math.round(contextPercent)}% of the model's context window, ` +
          "so it cannot take another message. At this size answers get slower and less accurate, and the " +
          "model may refuse the request outright. Start a new chat and bring over what you still need."
        : `This conversation has used ${Math.round(contextPercent)}% of the model's context window. ` +
          "The more a conversation holds, the slower, costlier and less accurate each answer gets, so for " +
          "a new question a new chat will likely serve you better."}
    </Alert>
  );

  const sendButton = (
    label: string,
    icon: React.ReactNode,
    props: { type?: "submit"; onClick?: () => void; disabled?: boolean; green?: boolean },
  ) => (
    <IconButton
      type={props.type ?? "button"}
      onClick={props.onClick}
      disabled={props.disabled}
      aria-label={label}
      title={label}
      sx={{
        width: 34,
        height: 34,
        flexShrink: 0,
        color: "common.white",
        bgcolor: props.green ? "success.main" : "primary.main",
        "&:hover": { bgcolor: props.green ? "success.dark" : "primary.dark" },
        "&.Mui-disabled": { bgcolor: "action.disabledBackground" },
        "&.Mui-focusVisible": { outline: `2px solid ${theme.palette.text.primary}`, outlineOffset: 2 },
      }}>
      {icon}
    </IconButton>
  );

  const inputForm = (
    <Box
      sx={{
        width: "100%",
        maxWidth: COLUMN_WIDTH,
        mx: "auto",
        px: hasMessages ? COLUMN_PADDING : 0,
        pb: hasMessages && disclaimerInContent ? 1 : 0,
        flexShrink: 0,
      }}>
      {contextNotice && <Box sx={{ mb: 1 }}>{contextNotice}</Box>}
      <Paper
        component="form"
        variant="outlined"
        onSubmit={handleSubmit}
        sx={{
          px: 0.75,
          pt: 1,
          pb: 0.5,
          borderRadius: "20px",
          backgroundImage: "none",
          bgcolor: theme.palette.mode === "dark" ? "grey.900" : "background.paper",
          borderColor: theme.palette.mode === "dark" ? "grey.700" : "grey.400",
          boxShadow: "0 1px 4px rgba(0, 0, 0, 0.08)",
          transition: theme.transitions.create("border-color", { duration: 150 }),
          "&:focus-within": { borderColor: theme.palette.mode === "dark" ? "primary.light" : "primary.main" },
        }}>
        {pendingAttachments.length > 0 && (
          <Box sx={{ px: 0.5 }}>
            <PendingAttachments
              attachments={pendingAttachments}
              onRemove={removeAttachment}
              disabled={isLoading}
            />
          </Box>
        )}
        <InputBase
          fullWidth
          multiline
          minRows={hasMessages ? 1 : 2}
          maxRows={isMobile ? 6 : 10}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={handlePaste}
          placeholder={
            pendingAttachments.length > 0
              ? "Add a message (optional)..."
              : isMobile && hasMessages
                ? "Ask a follow-up..."
                : placeholder
          }
          disabled={isLoading}
          autoFocus
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(e);
            }
          }}
          inputProps={{ "aria-label": "Message" }}
          sx={{ px: 1.25, py: 0, fontSize: "1rem", lineHeight: 1.5 }}
        />
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, mt: 0.5 }}>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            accept="image/*,.tsv,.csv,.txt,.xlsx,.xls"
            multiple
            style={{ display: "none" }}
          />
          <IconButton
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
            aria-label="Attach files"
            title="Attach files (images, TSV, CSV, TXT, Excel)"
            sx={{ width: 34, height: 34, flexShrink: 0 }}>
            <AttachFileIcon sx={{ fontSize: 20 }} />
          </IconButton>
          <ButtonBase
            onClick={(e) => setOptionsAnchor(e.currentTarget)}
            aria-haspopup="dialog"
            aria-expanded={Boolean(optionsAnchor)}
            sx={{
              minWidth: 0,
              height: 30,
              px: 1,
              gap: 0.5,
              borderRadius: "15px",
              color: "text.secondary",
              "&:hover, &[aria-expanded=true]": { bgcolor: "action.hover" },
              "&.Mui-focusVisible": { outline: "2px solid", outlineOffset: -2 },
            }}>
            <TuneIcon sx={{ fontSize: 18, display: { xs: "none", sm: "block" } }} />
            <Typography variant="body2" component="span" noWrap>
              Options{" "}
              <Box component="span" sx={{ opacity: 0.8 }}>
                ({verbosity}, {instructionsSummary})
              </Box>
            </Typography>
            <ExpandMoreIcon sx={{ fontSize: 18 }} />
          </ButtonBase>
          <Box sx={{ flex: 1 }} />
          {isLoading
            ? sendButton("Stop", <StopIcon fontSize="small" />, { onClick: handleStop })
            : wasStopped
              ? sendButton("Continue", <ContinueIcon fontSize="small" />, {
                  onClick: handleContinue,
                  green: true,
                })
              : sendButton("Send", <SendIcon fontSize="small" />, { type: "submit", disabled: !canSend })}
        </Box>
      </Paper>
      <Popover
        open={Boolean(optionsAnchor)}
        anchorEl={optionsAnchor}
        onClose={closeOptions}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{
          paper: {
            role: "dialog",
            "aria-label": "Options",
            sx: { p: 2, width: 480, maxWidth: "calc(100vw - 24px)", borderRadius: 2 },
          },
        }}>
        <Box sx={{ display: "flex", flexDirection: "column" }}>
          <OptionRow
            label="Answer"
            tooltip={
              <span style={{ whiteSpace: "pre-line" }}>
                How much detail should the answer contain?{"\n"}
                Brief - leads with the finding and the data behind it; ask a follow-up for anything left out (default){"\n"}
                Detailed - the full write-up: complete data extraction, then literature, then analysis
              </span>
            }>
            <RadioGroup
              row
              value={verbosity}
              onChange={(e) => setVerbosity(e.target.value as Verbosity)}>
              <FormControlLabel
                value="brief"
                control={<Radio size="small" />}
                label="Brief"
                sx={optionRadioSx}
              />
              <FormControlLabel
                value="detailed"
                control={<Radio size="small" />}
                label="Detailed"
                sx={optionRadioSx}
              />
            </RadioGroup>
          </OptionRow>
          <OptionRow
            label="Instructions"
            tooltip={
              <span style={{ whiteSpace: "pre-line" }}>
                Your own standing instructions, added to every message in this chat.{"\n"}
                Use them to say who you are and how you want answers written — e.g. "I am a statistical geneticist, always give effect sizes with standard errors".{"\n"}
                None - no extra instructions (default){"\n"}
                Manage instructions - create or edit your instruction sets
              </span>
            }>
            <Select
              size="small"
              displayEmpty
              value={instructionSetId ?? ""}
              onChange={(e) => {
                // the management dialog would otherwise open underneath the options
                if (e.target.value === MANAGE_INSTRUCTIONS_VALUE) closeOptions();
                handleInstructionSetChange(e.target.value);
              }}
              inputProps={{ "aria-label": "Instructions" }}
              sx={{
                fontSize: "0.875rem",
                minWidth: 160,
                "& .MuiSelect-select": { py: 0.375 },
              }}>
              <MenuItem value="" sx={{ fontSize: "0.875rem" }}>
                None
              </MenuItem>
              {instructionSets.map((set) => (
                <MenuItem key={set.id} value={set.id} sx={{ fontSize: "0.875rem" }}>
                  {set.name}
                </MenuItem>
              ))}
              <Divider />
              <MenuItem value={MANAGE_INSTRUCTIONS_VALUE} sx={{ fontSize: "0.875rem" }}>
                Manage instructions…
              </MenuItem>
            </Select>
          </OptionRow>
          <OptionRow
            label="Literature search"
            tooltip={
              <span style={{ whiteSpace: "pre-line" }}>
                Choose where to search for scientific literature.{"\n"}
                Perplexity - AI-powered search across the web, good for broad questions and recent findings{"\n"}
                Europe PMC - searches the Europe PubMed Central database directly, best for precise biomedical literature queries
              </span>
            }>
            <RadioGroup
              row
              value={literatureBackend}
              onChange={(e) => setLiteratureBackend(e.target.value as LiteratureBackend)}>
              <FormControlLabel
                value="perplexity"
                control={<Radio size="small" />}
                label="Perplexity"
                sx={optionRadioSx}
              />
              <FormControlLabel
                value="europepmc"
                control={<Radio size="small" />}
                label="Europe PMC"
                sx={optionRadioSx}
              />
            </RadioGroup>
          </OptionRow>
          {SHOW_TOOLS_CONTROL && (
          <OptionRow
            label="Tools"
            tooltip={
              <span style={{ whiteSpace: "pre-line" }}>
                Should the assistant write and run analysis code?{"\n"}
                Off - it queries the genetics results through the data tools, one gene, variant, phenotype or region at a time, and through the database query tools for questions that span datasets, but cannot run scripts{"\n"}
                On - it writes Python against the same data in a sandbox, which suits questions that span many phenotypes or genes at once; the per-dataset data tools are not offered, and it needs a reachable sandbox{"\n"}
                Either way it keeps the searches for genes, phenotypes and rsids and the external tools (literature, web, UniProt, gnomAD/Open Targets)
              </span>
            }>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  name="code"
                  checked={toolProfile === "code"}
                  onChange={(e) => setToolProfile(e.target.checked ? "code" : "nocode")}
                />
              }
              label="Code execution"
              sx={optionRadioSx}
            />
            {toolProfileCheck?.known && (
              // how big the surface the server resolves this to is. The count is LOCAL tools only —
              // gnomAD/Open Targets and RAG are proxied surfaces the endpoint deliberately leaves
              // out, so the tooltip says so rather than implying this is everything the model gets
              <Tooltip
                arrow
                placement="top"
                title="Local tools the server resolves this setting to. Proxied gnomAD / Open Targets and RAG tools are counted separately.">
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ whiteSpace: "nowrap", cursor: "help" }}>
                  {toolProfileCheck.count} tools
                </Typography>
              </Tooltip>
            )}
          </OptionRow>
          )}
        </Box>
        {contextUsage && (
          <Tooltip title="How much of the model's context window this conversation fills. Past a budget the server clears old tool results from the model's view, keeping the last two turns; past half, a new chat answers better" arrow placement="top">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.5 }}>
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                Conversation context
              </Typography>
              <LinearProgress
                variant="determinate"
                value={Math.min(contextUsage.context_percent, 100)}
                sx={{ flexGrow: 1, height: 4, borderRadius: 2 }}
              />
              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                {contextUsage.input_tokens >= 1000
                  ? `${(contextUsage.input_tokens / 1000).toFixed(1)}K`
                  : contextUsage.input_tokens} / {Math.round(contextUsage.context_window / 1000)}K tokens
              </Typography>
            </Box>
          </Tooltip>
        )}
      </Popover>
      <InstructionsDialog
        open={instructionsDialogOpen}
        onClose={() => {
          setInstructionsDialogOpen(false);
          // a set may have been renamed, created or archived while the dialog was open, and an
          // archive can invalidate the current selection
          void loadInstructionSets(true);
        }}
      />
      <MemoryDialog
        open={memoryDialogOpen}
        onClose={() => setMemoryDialogOpen(false)}
        projectId={projectId ?? null}
      />
    </Box>
  );

  const disclaimerLine = disclaimerInContent ? null : (
    <Tooltip title={DISCLAIMER}>
      <Typography
        variant="caption"
        color="text.secondary"
        noWrap
        tabIndex={0}
        sx={{ display: "block", textAlign: "center", mx: "auto", px: 1, lineHeight: "22px", flexShrink: 0, cursor: "help" }}>
        {DISCLAIMER_SHORT}
      </Typography>
    </Tooltip>
  );
  const disclaimerText = disclaimerInContent && (
    <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 3, mb: 1, textAlign: "center" }}>
      {DISCLAIMER}
    </Typography>
  );

  const dropZoneOverlay = isDragging && (
    <Box
      sx={{
        position: "absolute",
        inset: 0,
        bgcolor: "rgba(25, 118, 210, 0.1)",
        border: "2px dashed",
        borderColor: "primary.main",
        borderRadius: 2,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        pointerEvents: "none",
      }}>
      <Typography variant="h6" color="primary">
        Drop files here
      </Typography>
    </Box>
  );

  if (!hasMessages) {
    return (
      <Box
        sx={{ display: "flex", flexDirection: "column", height, position: "relative" }}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}>
        {dropZoneOverlay}
        <Box sx={{ flex: 1, minHeight: 0, overflow: "auto", px: COLUMN_PADDING }}>
          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              maxWidth: 800,
              mx: "auto",
              pt: { xs: 1.5, md: "clamp(16px, 9vh, 120px)" },
              pb: 2,
            }}>
            {!isMobile && !isShort && frontPageHeader && <Box sx={{ mb: 3 }}>{frontPageHeader}</Box>}
            {errorBanner}
            {!readOnly && inputForm}
            {!readOnly && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1, px: 1 }}>
                Tip: Keep conversations focused. Start a new conversation when switching topics for better results.
              </Typography>
            )}

            {!readOnly && exampleQuestions && exampleQuestions.length > 0 && (
              <Box sx={{ mt: 3 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1, px: 1 }}>
                  Try asking:
                </Typography>
                <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
                  {exampleQuestions.map((question, index) => (
                    <Chip
                      key={index}
                      label={question}
                      onClick={() => sendMessage(question)}
                      disabled={isLoading}
                      sx={{
                        height: "auto",
                        justifyContent: "flex-start",
                        py: 1,
                        borderRadius: 2,
                        fontSize: "0.875rem",
                        lineHeight: 1.43,
                        "& .MuiChip-label": { whiteSpace: "normal", textAlign: "left" },
                      }}
                      variant="outlined"
                    />
                  ))}
                </Box>
              </Box>
            )}
            {!readOnly && frontPageExtra}
            {disclaimerText}
          </Box>
        </Box>
        {disclaimerLine}
      </Box>
    );
  }

  // with messages: messages area with fixed input at bottom
  return (
    <Box
      sx={{ display: "flex", flexDirection: "column", height, position: "relative" }}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}>
      {dropZoneOverlay}
      <Box sx={{ flex: 1, minHeight: 0, position: "relative" }}>
        <Box
          ref={messagesContainerRef}
          onScroll={handleScroll}
          // positioned, so that absolute content inside scrolls here instead of growing the shell
          sx={{ height: "100%", overflow: "auto", position: "relative" }}>
          <Box sx={{ maxWidth: COLUMN_WIDTH, mx: "auto", px: COLUMN_PADDING, pt: 2, pb: 1 }}>
            {messages.map((message, index) => {
              const isUser = message.role === "user";
              return (
                <Box key={message.id || index} sx={{ mb: 3 }}>
                  <Box
                    sx={
                      isUser
                        ? {
                            width: "fit-content",
                            maxWidth: { xs: "92%", md: `min(80%, ${PROSE_WIDTH})` },
                            ml: "auto",
                            px: 2,
                            py: 1,
                            borderRadius: 3,
                            bgcolor: "primary.main",
                            color: "primary.contrastText",
                            "& a, & button": { color: "inherit" },
                            // these keep the page's own background
                            "& code, & pre, & th": { color: "text.primary" },
                          }
                        : undefined
                    }>
                    {isUser ? (
                      <Typography
                        variant="caption"
                        sx={{ display: "block", mb: 1, fontWeight: "bold", opacity: 0.8 }}>
                        You
                      </Typography>
                    ) : (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: "block", mb: 0.5, fontWeight: "bold" }}>
                        {APP_NAME}
                        {message.role === "assistant" && messageNote(message) && (
                          <Box component="span" sx={{ fontWeight: "normal", ml: 1 }}>
                            {messageNote(message)}
                          </Box>
                        )}
                      </Typography>
                    )}
                    {/* covers the session becoming unfiled after the memory event already
                        set usedMemory (e.g. removed from the project while the chat stays open) */}
                    {message.role === "assistant" && message.usedMemory && projectId && (
                      <Chip
                        icon={<PsychologyIcon />}
                        label={`Used ${memoryProjectName ?? "project"} memory`}
                        size="small"
                        variant="outlined"
                        onClick={() => setMemoryDialogOpen(true)}
                        sx={{ mb: 1 }}
                      />
                    )}
                    {message.attachments && message.attachments.length > 0 && (
                      <MessageAttachments
                        attachments={message.attachments}
                        isUserMessage={message.role === "user"}
                      />
                    )}
                    <Box sx={markdownStyles}>
                      {message.content ? (
                        <MessageContent
                          content={message.content}
                          rehypePlugins={message.role === "assistant" ? messageRehypePlugins : undefined}
                        />
                      ) : message.attachments && message.attachments.length > 0 ? null : (
                        <Typography variant="body2" color="text.secondary" fontStyle="italic">
                          ...
                        </Typography>
                      )}
                      {isLoading && message.role === "assistant" && index === messages.length - 1 && message.content && (
                        <Box
                          component="span"
                          sx={{
                            display: "inline-block",
                            width: 8,
                            height: 8,
                            borderRadius: "50%",
                            backgroundColor: "primary.main",
                            ml: 0.5,
                            verticalAlign: "middle",
                            animation: "pulse 1.2s ease-in-out infinite",
                            "@keyframes pulse": {
                              "0%, 100%": { opacity: 0.3 },
                              "50%": { opacity: 1 },
                            },
                          }}
                        />
                      )}
                    </Box>
                  </Box>
                </Box>
              );
            })}

            {/* before the first token, and again whenever the model goes back to reasoning
                mid-response — the latter is otherwise a silent gap */}
            {isLoading && (isThinking || messages[messages.length - 1]?.content === "") && (
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 2 }}>
                <CircularProgress size={20} />
                <Typography variant="body2" color="text.secondary">
                  Thinking...
                </Typography>
              </Box>
            )}

            {disclaimerText}
            <div ref={messagesEndRef} />
          </Box>
        </Box>
        {!shouldAutoScroll && (
          <Fab
            size="small"
            aria-label="Scroll to the latest message"
            onClick={scrollToBottom}
            sx={{
              position: "absolute",
              bottom: 8,
              left: "50%",
              transform: "translateX(-50%)",
              width: 36,
              height: 36,
              minHeight: 36,
              color: "text.primary",
              bgcolor: "background.paper",
              border: 1,
              borderColor: "divider",
              boxShadow: 2,
              "&:hover": { bgcolor: theme.palette.mode === "dark" ? "grey.800" : "grey.100" },
            }}>
            <ArrowDownIcon fontSize="small" />
          </Fab>
        )}
      </Box>

      {errorBanner && (
        <Box sx={{ width: "100%", maxWidth: COLUMN_WIDTH, mx: "auto", px: COLUMN_PADDING }}>{errorBanner}</Box>
      )}
      {!readOnly && inputForm}
      {disclaimerLine}
    </Box>
  );
};
