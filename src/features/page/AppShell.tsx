import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Theme } from "@mui/material/styles";
import {
  Box,
  Button,
  ButtonBase,
  Divider,
  Drawer,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import AccountCircleIcon from "@mui/icons-material/AccountCircleOutlined";
import AddIcon from "@mui/icons-material/Add";
import AdminPanelSettingsIcon from "@mui/icons-material/AdminPanelSettingsOutlined";
import Brightness4Icon from "@mui/icons-material/Brightness4";
import Brightness7Icon from "@mui/icons-material/Brightness7";
import BuildIcon from "@mui/icons-material/BuildOutlined";
import ChatIcon from "@mui/icons-material/ChatBubbleOutline";
import DatasetIcon from "@mui/icons-material/DatasetOutlined";
import EditNoteIcon from "@mui/icons-material/EditNote";
import FeedbackIcon from "@mui/icons-material/FeedbackOutlined";
import HelpIcon from "@mui/icons-material/HelpOutline";
import InfoIcon from "@mui/icons-material/InfoOutlined";
import KeyIcon from "@mui/icons-material/KeyOutlined";
import LogoutIcon from "@mui/icons-material/Logout";
import MenuIcon from "@mui/icons-material/Menu";
import PersonAddIcon from "@mui/icons-material/PersonAddOutlined";
import PsychologyIcon from "@mui/icons-material/PsychologyOutlined";
import SidebarIcon from "@mui/icons-material/ViewSidebarOutlined";
import TableIcon from "@mui/icons-material/TableChartOutlined";
import TableRowsIcon from "@mui/icons-material/TableRowsOutlined";
import UnfoldMoreIcon from "@mui/icons-material/UnfoldMore";
import { useHotkeys } from "react-hotkeys-hook";
import { Link as RouterLink, useLocation, useNavigate } from "react-router";
import appLogo from "../../assets/finngenie-leonardo-gemini-2.5-flash-recraft-vectorized-claude-cropped.svg";
import { APP_NAME } from "@/config/appName";
import { SHOW_TOOLS_BUTTON } from "@/config/showToolsButton";
import { useLastChatStore } from "@/store/store.lastChat";
import { useSidebarStore, type SidebarKind } from "@/store/store.sidebar";
import { useThemeStore } from "@/store/store.theme";
import { useAuth } from "@/store/useAuth";
import { AboutDialog } from "../chat/AboutDialog";
import { AccessGrantDialog } from "../chat/AccessGrantDialog";
import { DatasetsDialog } from "../chat/DatasetsDialog";
import { FeedbackDialog } from "../chat/FeedbackDialog";
import { InstructionsDialog } from "../chat/InstructionsDialog";
import { MemoryDialog } from "../chat/MemoryDialog";
import { SchemaDrawer } from "../chat/SchemaDrawer";
import { useSchema } from "../chat/schemaApi";
import { ToolsDialog } from "../chat/ToolsDialog";
import { useSchemaHashRoute } from "../chat/useSchemaHashRoute";
import McpTokenDialog from "./McpTokenDialog";
import { FullTiltGenomicsLink, PartnerLogos } from "./PartnerLogos";

const SIDEBAR_WIDTH = 280;
const RAIL_WIDTH = 56;

const under = (path: string, root: string) => path === root || path.startsWith(`${root}/`);

// the LD lookup is a view of the annotation tool, and / opens the chat. the gene evidence page
// (/gene) is routed but not offered here
const NAV = [
  {
    label: "Chat",
    to: "/",
    icon: ChatIcon,
    isCurrent: (path: string) => path === "/" || under(path, "/chat"),
  },
  {
    label: "Anno",
    to: "/anno",
    icon: TableRowsIcon,
    isCurrent: (path: string) => under(path, "/anno") || under(path, "/ld"),
  },
];

const SOUNDS = [
  "https://sound.peal.io/ps/audios/000/029/713/original/youtube_29713.mp3?1553760622",
  "https://sound.peal.io/ps/audios/000/029/696/original/youtube_29696.mp3?1553758748",
  "https://sound.peal.io/ps/audios/000/029/706/original/youtube_29706.mp3?1553759924",
  "https://sound.peal.io/ps/audios/000/029/716/original/youtube_29716.mp3?1553760827",
  "https://sound.peal.io/ps/audios/000/029/697/original/youtube_29697.mp3?1553758854",
  "https://sound.peal.io/ps/audios/000/029/712/original/youtube_29712.mp3?1553760486",
  "https://sound.peal.io/ps/audios/000/029/699/original/youtube_29699.mp3?1553759113",
  "https://sound.peal.io/ps/audios/000/029/714/original/youtube_29714.mp3?1553760710",
  "https://sound.peal.io/ps/audios/000/029/710/original/youtube_29710.mp3?1553760216",
  "https://sound.peal.io/ps/audios/000/029/697/original/youtube_29697.mp3?1553758854",
  "https://sound.peal.io/ps/audios/000/029/707/original/youtube_29707.mp3?1553759990",
];
const playSound = () => new Audio(SOUNDS[Math.floor(Math.random() * SOUNDS.length)]).play();

// the main shade of the primary colour is too dim on the dark background
const mark = (theme: Theme) =>
  theme.palette.primary[theme.palette.mode === "dark" ? "light" : "main"];

const focusRing = (theme: Theme) => ({
  "&.Mui-focusVisible": { outline: `2px solid ${mark(theme)}`, outlineOffset: -2 },
});

export interface RailAction {
  label: string;
  icon: ReactNode;
  onClick: () => void;
}

export interface SidebarSlot {
  /** the Chat / Anno links, for the page to place among its own sidebar content */
  nav: ReactNode;
  /** closes the drawer the sidebar is in on a small screen */
  onNavigate: () => void;
}

interface AppShellProps {
  kind: SidebarKind;
  children: ReactNode;
  /** what the sidebar holds between the app name and the foot */
  sidebar?: (slot: SidebarSlot) => ReactNode;
  /** the sidebar's main actions, for the collapsed strip */
  railActions?: RailAction[];
  /** title and actions; beside the menu button on a small screen */
  topBar?: ReactNode;
  /** whether `topBar` also gets a row of its own where the sidebar is permanent */
  topBarOnDesktop?: boolean;
  /** what the app name does; defaults to opening a new chat at / */
  onHome?: () => void;
}

/**
 * The frame of every page: a full-height sidebar holding the navigation, the account and the
 * informational dialogs, and the page beside it. Below md the sidebar is a drawer.
 */
export const AppShell = ({
  kind,
  children,
  sidebar,
  railActions,
  topBar,
  topBarOnDesktop = false,
  onHome,
}: AppShellProps) => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { isAuthenticated, isAdmin, user, login, logout, accessGrants } = useAuth();

  const collapsed = useSidebarStore((s) => s.collapsed[kind]);
  const setCollapsed = useSidebarStore((s) => s.setCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const toggledRef = useRef(false);
  const toggleCollapsed = () => {
    toggledRef.current = true;
    setCollapsed(kind, !collapsed);
  };
  // the button that was pressed is gone after the toggle; hand the focus to its counterpart
  useEffect(() => {
    if (!toggledRef.current) return;
    toggledRef.current = false;
    toggleRef.current?.focus();
  }, [collapsed]);

  const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)");
  const { isDarkMode, setDarkMode } = useThemeStore();
  const actualDarkMode = isDarkMode ?? prefersDarkMode;
  const toggleTheme = () => setDarkMode(!actualDarkMode);
  useHotkeys("ctrl+s", () => void playSound());

  const [infoAnchor, setInfoAnchor] = useState<HTMLElement | null>(null);
  const [accountAnchor, setAccountAnchor] = useState<HTMLElement | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [datasetsOpen, setDatasetsOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [accessGrantOpen, setAccessGrantOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);

  // hash-based deep linking for SchemaDrawer; known view names come from the cached schema
  const { data: schemaData } = useSchema();
  const knownSchemaViews = useMemo(() => schemaData?.tables.map((t) => t.name), [schemaData]);
  const schemaRoute = useSchemaHashRoute(knownSchemaViews);

  const closeDrawer = () => setDrawerOpen(false);
  const goHome = () => {
    closeDrawer();
    if (onHome) onHome();
    else navigate("/");
  };
  const pick = (close: () => void, action: () => void) => () => {
    close();
    closeDrawer();
    action();
  };
  const closeInfo = () => setInfoAnchor(null);
  const closeAccount = () => setAccountAnchor(null);

  const isPublic = import.meta.env.VITE_TARGET === "public";
  const themeIcon = actualDarkMode ? <Brightness7Icon fontSize="small" /> : <Brightness4Icon fontSize="small" />;

  const infoItems: Array<{
    key: string;
    label: string;
    hint?: string;
    icon: ReactNode;
    onClick: () => void;
    // drawn to stand out from the informational entries: it changes who can log in
    highlight?: boolean;
  }> = [
    { key: "about", label: "About", icon: <InfoIcon fontSize="small" />, onClick: () => setAboutOpen(true) },
    { key: "feedback", label: "Feedback", icon: <FeedbackIcon fontSize="small" />, onClick: () => setFeedbackOpen(true) },
    { key: "tokens", label: "MCP/API Keys", icon: <KeyIcon fontSize="small" />, onClick: () => setTokensOpen(true) },
    { key: "datasets", label: "Datasets", icon: <DatasetIcon fontSize="small" />, onClick: () => setDatasetsOpen(true) },
    ...(SHOW_TOOLS_BUTTON
      ? [
          {
            key: "tools",
            label: "Tools",
            hint: "What the assistant can call",
            icon: <BuildIcon fontSize="small" />,
            onClick: () => setToolsOpen(true),
          },
        ]
      : []),
    {
      key: "tables",
      label: "Tables",
      hint: "Database tables",
      icon: <TableIcon fontSize="small" />,
      onClick: () => schemaRoute.openEmpty(),
    },
    ...(accessGrants
      ? [
          {
            key: "access-grant",
            label: accessGrants.label,
            hint: "Grant temporary access",
            icon: <PersonAddIcon fontSize="small" color="secondary" />,
            onClick: () => setAccessGrantOpen(true),
            highlight: true,
          },
        ]
      : []),
  ];

  // Chat returns to the conversation that was open; New Chat and the app name start a blank one.
  // on the chat itself the link stays put, or it would change the URL under the conversation
  const lastChatId = useLastChatStore((s) => s.sessionId);
  const hrefOf = (item: (typeof NAV)[number]) => {
    if (item.to !== "/") return item.to;
    if (item.isCurrent(pathname)) return pathname;
    return lastChatId ? `/chat/${lastChatId}` : "/";
  };

  const nav = (
    <Box component="nav" aria-label="main" sx={{ display: "flex", gap: 0.5, px: 1, py: 0.5 }}>
      {NAV.map((item) => {
        const current = item.isCurrent(pathname);
        return (
          // client-side routing, not href, so moving between pages does not reload the app
          <ButtonBase
            key={item.to}
            component={RouterLink}
            to={hrefOf(item)}
            onClick={closeDrawer}
            aria-current={current ? "page" : undefined}
            sx={(t) => ({
              flex: 1,
              minHeight: 36,
              gap: 1,
              borderRadius: 2,
              typography: "body2",
              fontWeight: current ? 600 : 400,
              color: current ? mark(t) : "text.secondary",
              bgcolor: current ? "action.selected" : "transparent",
              "&:hover": { bgcolor: current ? "action.selected" : "action.hover" },
              ...focusRing(t),
            })}>
            <item.icon sx={{ fontSize: 18 }} />
            {item.label}
          </ButtonBase>
        );
      })}
    </Box>
  );

  const brand = (
    <Box sx={{ display: "flex", alignItems: "center", pl: 1, pr: 1, height: 48, flexShrink: 0 }}>
      <ButtonBase
        onClick={goHome}
        aria-label={`${APP_NAME} home`}
        sx={(t) => ({ gap: 1, px: 1, height: 40, borderRadius: 2, ...focusRing(t) })}>
        <Box component="img" src={appLogo} alt="" sx={{ height: 30 }} />
        <Typography component="span" sx={{ fontWeight: 600, fontSize: "1.0625rem" }}>
          {APP_NAME}
        </Typography>
      </ButtonBase>
      <Box sx={{ flex: 1 }} />
      {!isMobile && (
        <Tooltip title="Collapse sidebar">
          <IconButton
            ref={collapsed ? undefined : toggleRef}
            onClick={toggleCollapsed}
            aria-label="Collapse sidebar"
            aria-expanded
            size="small">
            <SidebarIcon fontSize="small" sx={{ transform: "scaleX(-1)" }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  );

  const footRow = {
    width: "100%",
    minHeight: 36,
    px: 1,
    gap: 1.25,
    borderRadius: 2,
    justifyContent: "flex-start",
    typography: "body2",
    "&:hover": { bgcolor: "action.hover" },
  } as const;

  const foot = (
    <Box sx={{ borderTop: 1, borderColor: "divider", px: 1, pt: 0.5, pb: 1, flexShrink: 0 }}>
      <ButtonBase
        onClick={(e: MouseEvent<HTMLElement>) => setInfoAnchor(e.currentTarget)}
        aria-haspopup="menu"
        sx={(t) => ({ ...footRow, ...focusRing(t) })}>
        <HelpIcon fontSize="small" sx={{ color: "text.secondary" }} />
        <Box component="span" sx={{ flex: 1, textAlign: "left" }}>
          Help and data
        </Box>
        <UnfoldMoreIcon sx={{ fontSize: 18, color: "text.disabled" }} />
      </ButtonBase>
      {isAuthenticated ? (
        <ButtonBase
          onClick={(e: MouseEvent<HTMLElement>) => setAccountAnchor(e.currentTarget)}
          aria-haspopup="menu"
          aria-label={`Account: ${user ?? ""}`}
          sx={(t) => ({ ...footRow, ...focusRing(t) })}>
          <AccountCircleIcon fontSize="small" sx={{ color: "text.secondary" }} />
          <Typography component="span" variant="body2" noWrap sx={{ flex: 1, textAlign: "left" }}>
            {user}
          </Typography>
          <UnfoldMoreIcon sx={{ fontSize: 18, color: "text.disabled" }} />
        </ButtonBase>
      ) : (
        <Box sx={{ display: "flex", alignItems: "center", minHeight: 36 }}>
          {!isPublic && (
            <Button size="small" onClick={() => login()}>
              Login
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          <IconButton size="small" onClick={toggleTheme} aria-label="toggle theme">
            {themeIcon}
          </IconButton>
        </Box>
      )}
      <Box
        sx={{ display: "flex", px: 1, pt: 0.75 }}
        onDoubleClick={(e) => {
          if (e.target instanceof HTMLImageElement && e.target.alt === "FinnGen") void playSound();
        }}>
        <PartnerLogos height={20} />
      </Box>
    </Box>
  );

  const slot: SidebarSlot = { nav, onNavigate: closeDrawer };
  const fullSidebar = (
    <Box sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {brand}
      <Box sx={{ flex: 1, minHeight: 0 }}>
        {sidebar ? (
          sidebar(slot)
        ) : (
          <>
            <Box sx={{ px: 1, pb: 0.5 }}>
              <Button
                variant="outlined"
                fullWidth
                color={theme.palette.mode === "dark" ? "inherit" : "primary"}
                startIcon={<AddIcon />}
                onClick={goHome}
                sx={{ justifyContent: "flex-start", borderRadius: 2, borderColor: "divider", textTransform: "none" }}>
                New Chat
              </Button>
            </Box>
            {nav}
          </>
        )}
      </Box>
      {foot}
    </Box>
  );

  const railButton = (label: string, icon: ReactNode, onClick: (e: MouseEvent<HTMLElement>) => void) => (
    <Tooltip key={label} title={label} placement="right">
      <IconButton aria-label={label} onClick={onClick} sx={{ width: 40, height: 40 }}>
        {icon}
      </IconButton>
    </Tooltip>
  );

  const rail = (
    <Box
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 0.5,
        pt: 0.5,
        pb: 1.5,
        overflowY: "auto",
      }}>
      <Tooltip title="Expand sidebar" placement="right">
        <IconButton
          ref={collapsed ? toggleRef : undefined}
          onClick={toggleCollapsed}
          aria-label="Expand sidebar"
          aria-expanded={false}
          sx={{ width: 40, height: 40 }}>
          <SidebarIcon fontSize="small" sx={{ transform: "scaleX(-1)" }} />
        </IconButton>
      </Tooltip>
      {(railActions ?? [{ label: "New Chat", icon: <AddIcon fontSize="small" />, onClick: goHome }]).map(
        (a) => railButton(a.label, a.icon, a.onClick)
      )}
      <Divider flexItem sx={{ mx: 1.5, my: 0.5 }} />
      <Box component="nav" aria-label="main" sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
        {NAV.map((item) => {
          const current = item.isCurrent(pathname);
          return (
            <ButtonBase
              key={item.to}
              component={RouterLink}
              to={hrefOf(item)}
              aria-current={current ? "page" : undefined}
              sx={(t) => ({
                width: 48,
                py: 0.75,
                flexDirection: "column",
                borderRadius: 2,
                typography: "caption",
                lineHeight: 1.3,
                fontWeight: current ? 600 : 400,
                color: current ? mark(t) : "text.secondary",
                bgcolor: current ? "action.selected" : "transparent",
                "&:hover": { bgcolor: current ? "action.selected" : "action.hover" },
                ...focusRing(t),
              })}>
              <item.icon sx={{ fontSize: 20 }} />
              {item.label}
            </ButtonBase>
          );
        })}
      </Box>
      <Box sx={{ flex: 1 }} />
      {railButton("Help and data", <HelpIcon fontSize="small" />, (e) => setInfoAnchor(e.currentTarget))}
      {isAuthenticated ? (
        railButton(`Account: ${user ?? ""}`, <AccountCircleIcon fontSize="small" />, (e) =>
          setAccountAnchor(e.currentTarget)
        )
      ) : (
        <>
          {!isPublic && (
            <Button size="small" onClick={() => login()} sx={{ minWidth: 0, textTransform: "none" }}>
              Login
            </Button>
          )}
          {railButton("toggle theme", themeIcon, toggleTheme)}
        </>
      )}
      <FullTiltGenomicsLink size={22} />
    </Box>
  );

  const isChat = kind === "chat";
  const sidebarBg = theme.palette.mode === "dark" ? "grey.900" : "grey.50";

  return (
    <Box
      sx={{
        display: "flex",
        // the chat scrolls its transcript and never the window; the table pages scroll the window
        ...(isChat ? { height: "100dvh", overflow: "hidden" } : { minHeight: "100dvh" }),
      }}>
      {isMobile ? (
        <Drawer
          anchor="left"
          open={drawerOpen}
          onClose={closeDrawer}
          ModalProps={{ keepMounted: true }}
          PaperProps={{
            sx: { width: 300, maxWidth: "85vw", bgcolor: sidebarBg, backgroundImage: "none" },
          }}>
          {fullSidebar}
        </Drawer>
      ) : (
        <Box
          component="aside"
          aria-label="sidebar"
          sx={{
            width: collapsed ? RAIL_WIDTH : SIDEBAR_WIDTH,
            flexShrink: 0,
            position: "sticky",
            top: 0,
            height: "100dvh",
            bgcolor: sidebarBg,
            borderRight: 1,
            borderColor: "divider",
          }}>
          {collapsed && rail}
          {/* stays mounted while collapsed: the history list holds which projects are open */}
          <Box sx={{ height: "100%", display: collapsed ? "none" : "block" }}>{fullSidebar}</Box>
        </Box>
      )}

      <Box
        component="main"
        sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
        {(isMobile || (topBar && topBarOnDesktop)) && (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: { xs: 0.5, sm: 1 },
              minHeight: 44,
              flexShrink: 0,
              px: { xs: 0.5, md: 2 },
              borderBottom: 1,
              borderColor: "divider",
            }}>
            {isMobile && (
              <IconButton
                aria-label="Open menu"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen(true)}>
                <MenuIcon />
              </IconButton>
            )}
            {topBar ?? (
              <Typography component="span" sx={{ fontWeight: 600 }}>
                {NAV.find((n) => n.isCurrent(pathname))?.label ?? APP_NAME}
              </Typography>
            )}
          </Box>
        )}
        {isChat ? (
          children
        ) : (
          <Box sx={{ px: { xs: 1.5, md: 2 }, pb: 2, pt: { xs: 0, md: 0.5 }, minWidth: 0 }}>{children}</Box>
        )}
      </Box>

      <Menu
        anchorEl={infoAnchor}
        open={Boolean(infoAnchor)}
        onClose={closeInfo}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { sx: { minWidth: 248 } } }}>
        {infoItems.map((item) => (
          <MenuItem key={item.key} dense onClick={pick(closeInfo, item.onClick)}>
            <ListItemIcon>{item.icon}</ListItemIcon>
            <ListItemText
              primary={item.label}
              secondary={item.hint}
              primaryTypographyProps={
                item.highlight ? { fontWeight: 600, color: "secondary" } : undefined
              }
            />
          </MenuItem>
        ))}
      </Menu>
      <Menu
        anchorEl={accountAnchor}
        open={Boolean(accountAnchor)}
        onClose={closeAccount}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { sx: { minWidth: 248 } } }}>
        {isAdmin && (
          <MenuItem dense onClick={pick(closeAccount, () => navigate("/admin"))}>
            <ListItemIcon>
              <AdminPanelSettingsIcon fontSize="small" />
            </ListItemIcon>
            Admin
          </MenuItem>
        )}
        <MenuItem dense onClick={pick(closeAccount, () => setInstructionsOpen(true))}>
          <ListItemIcon>
            <EditNoteIcon fontSize="small" />
          </ListItemIcon>
          Instructions
        </MenuItem>
        <MenuItem dense onClick={pick(closeAccount, () => setMemoryOpen(true))}>
          <ListItemIcon>
            <PsychologyIcon fontSize="small" />
          </ListItemIcon>
          Memory
        </MenuItem>
        <MenuItem dense onClick={toggleTheme}>
          <ListItemIcon>{themeIcon}</ListItemIcon>
          {actualDarkMode ? "Light mode" : "Dark mode"}
        </MenuItem>
        <Divider />
        <MenuItem dense onClick={pick(closeAccount, logout)}>
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Logout
        </MenuItem>
      </Menu>

      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <McpTokenDialog open={tokensOpen} onClose={() => setTokensOpen(false)} />
      <DatasetsDialog open={datasetsOpen} onClose={() => setDatasetsOpen(false)} />
      <ToolsDialog open={toolsOpen} onClose={() => setToolsOpen(false)} />
      {accessGrants && (
        <AccessGrantDialog
          open={accessGrantOpen}
          onClose={() => setAccessGrantOpen(false)}
          label={accessGrants.label}
          expiresAt={accessGrants.expiresAt}
        />
      )}
      {isAuthenticated && (
        <>
          <InstructionsDialog open={instructionsOpen} onClose={() => setInstructionsOpen(false)} />
          <MemoryDialog open={memoryOpen} onClose={() => setMemoryOpen(false)} projectId={null} />
        </>
      )}
      <SchemaDrawer
        open={schemaRoute.open}
        onClose={schemaRoute.close}
        selectedView={schemaRoute.selectedView}
        onSelectView={schemaRoute.openTo}
        onShowOverview={schemaRoute.clearSelection}
      />
    </Box>
  );
};
