import { useEffect, useRef, useState } from "react";
import { TextField, type SxProps, type Theme } from "@mui/material";

/** matches the server's cap on a conversation title */
export const MAX_TITLE_LENGTH = 200;

/** a name edited in place: Enter saves, Esc cancels */
export const InlineRenameField = ({
  initial,
  ariaLabel,
  onSubmit,
  onClose,
  showHint = true,
  sx,
}: {
  initial: string;
  ariaLabel: string;
  /** rejects on failure: the field stays open and shows the message */
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
  /** off where there is no room under the field; an error is shown regardless */
  showHint?: boolean;
  sx?: SxProps<Theme>;
}) => {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // a tick late rather than autoFocus: the menu that opens this field still traps focus
  // during the commit that mounts it, and takes an immediate focus straight back
  useEffect(() => {
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const submit = async () => {
    const name = value.trim();
    if (!name || name === initial) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await onSubmit(name);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename");
      setSaving(false);
    }
  };

  return (
    <TextField
      size="small"
      inputRef={inputRef}
      variant="standard"
      value={value}
      disabled={saving}
      error={Boolean(error)}
      helperText={error ?? (showHint ? "Enter to save, Esc to cancel" : undefined)}
      inputProps={{ "aria-label": ariaLabel, maxLength: MAX_TITLE_LENGTH }}
      onChange={(e) => {
        setValue(e.target.value);
        setError(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") void submit();
        else if (e.key === "Escape") onClose();
      }}
      sx={sx}
    />
  );
};
