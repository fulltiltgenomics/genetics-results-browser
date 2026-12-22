import { useState, type ReactNode } from "react";
import {
  Box,
  ButtonBase,
  Chip,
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
import {
  EditOutlined as EditIcon,
  ExpandMore as ExpandMoreIcon,
  VisibilityOff,
} from "@mui/icons-material";
import { InlineRenameField } from "./InlineRenameField";

export interface ConversationAction {
  /** kept when the label changes: Share turns into Unshare while its popover hangs from the button */
  id: string;
  label: string;
  tooltip: string;
  icon: ReactNode;
  /** `anchor` is where a menu or popover the action opens should hang from */
  onClick: (anchor: HTMLElement) => void;
}

/** the open conversation's title and actions, as the app bar shows them. Below md the icons do
 *  not fit beside a legible title, so the title itself opens them as a menu */
export const ConversationBar = ({
  title,
  secret,
  actions: otherActions,
  rename,
}: {
  title: string;
  secret: boolean;
  actions: ConversationAction[];
  /** absent where the title is not the user's to change. `initial` is the stored title, which
   *  `title` is not while the conversation is still unnamed */
  rename?: { initial: string; onSubmit: (title: string) => Promise<void> };
}) => {
  const compact = useMediaQuery(useTheme().breakpoints.down("md"));
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [renaming, setRenaming] = useState(false);

  const actions: ConversationAction[] = rename
    ? [
        {
          id: "rename",
          label: "Rename",
          tooltip: "Rename this conversation",
          icon: <EditIcon fontSize="small" />,
          onClick: () => setRenaming(true),
        },
        ...otherActions,
      ]
    : otherActions;

  const heading = (
    <Typography component="h1" noWrap title={title} sx={{ fontSize: "1rem", fontWeight: 500, minWidth: 0 }}>
      {title}
    </Typography>
  );

  return (
    <>
      {renaming && rename ? (
        <InlineRenameField
          initial={rename.initial}
          ariaLabel={`Rename conversation: ${title}`}
          onSubmit={rename.onSubmit}
          onClose={() => setRenaming(false)}
          // the app bar has no height to give a hint line
          showHint={false}
          sx={{
            flex: "0 1 420px",
            minWidth: 120,
            "& .MuiFormHelperText-root": { position: "absolute", top: "100%" },
          }}
        />
      ) : compact && actions.length > 0 ? (
        <ButtonBase
          aria-label={`Conversation actions: ${title}`}
          aria-haspopup="menu"
          aria-expanded={Boolean(menuAnchor)}
          onClick={(e) => setMenuAnchor(e.currentTarget)}
          sx={{
            minWidth: 0,
            minHeight: 36,
            px: 0.75,
            borderRadius: 1,
            "&:hover, &.Mui-focusVisible": { bgcolor: "action.hover" },
          }}>
          {heading}
          <ExpandMoreIcon fontSize="small" sx={{ color: "text.secondary", flexShrink: 0 }} />
        </ButtonBase>
      ) : (
        heading
      )}
      {secret && (
        <Chip
          icon={<VisibilityOff sx={{ fontSize: 16 }} />}
          label="Not Saved"
          color="warning"
          size="small"
          sx={{ flexShrink: 0, ml: 0.5 }}
        />
      )}
      {compact ? (
        // disableRestoreFocus: the menu's button is gone once Rename swaps the title for a
        // field, and restoring focus there would take it from that field
        <Menu
          anchorEl={menuAnchor}
          open={Boolean(menuAnchor)}
          disableRestoreFocus
          onClose={() => setMenuAnchor(null)}>
          {actions.map((action) => (
            <MenuItem
              key={action.id}
              onClick={() => {
                const anchor = menuAnchor!;
                setMenuAnchor(null);
                action.onClick(anchor);
              }}>
              <ListItemIcon>{action.icon}</ListItemIcon>
              <ListItemText>{action.label}</ListItemText>
            </MenuItem>
          ))}
        </Menu>
      ) : (
        <Box sx={{ display: "flex", flexShrink: 0, color: "text.secondary" }}>
          {actions.map((action) => (
            <Tooltip key={action.id} title={action.tooltip}>
              <IconButton
                size="small"
                color="inherit"
                aria-label={action.label}
                onClick={(e) => action.onClick(e.currentTarget)}>
                {action.icon}
              </IconButton>
            </Tooltip>
          ))}
        </Box>
      )}
    </>
  );
};
