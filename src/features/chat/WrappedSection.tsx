import { useRef, useState } from "react";
import { Box, Button, Collapse, IconButton, Paper, Typography } from "@mui/material";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import PrintIcon from "@mui/icons-material/Print";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import type { Wrapped, WrappedCard } from "./wrappedApi";

export const WRAPPED_COLLAPSED_KEY = "genegenie-wrapped-collapsed";

const collapsedKey = (year: number) => `${WRAPPED_COLLAPSED_KEY}-${year}`;

const Markdown = ({ children }: { children: string }) => (
  <Box sx={{ "& p": { my: 0.75 }, "& ul, & ol": { my: 0.5, pl: 3 }, "& table": { borderCollapse: "collapse" }, "& td, & th": { border: 1, borderColor: "divider", px: 1, py: 0.25 } }}>
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
  </Box>
);

function printCard(title: string, node: HTMLElement | null) {
  const win = window.open("", "_blank");
  if (!win || !node) return;
  win.document.title = title;
  const heading = win.document.createElement("h2");
  heading.textContent = title;
  win.document.body.style.fontFamily = "sans-serif";
  win.document.body.appendChild(heading);
  // react-markdown renders no raw HTML, so this is markup the page itself produced
  win.document.body.insertAdjacentHTML("beforeend", node.innerHTML);
  win.document.close();
  win.focus();
  win.print();
}

const Card = ({ card }: { card: WrappedCard }) => {
  const bodyRef = useRef<HTMLDivElement>(null);
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Typography variant="subtitle1" fontWeight="bold">
          {card.title}
        </Typography>
        {card.printable && (
          <Button size="small" startIcon={<PrintIcon />} onClick={() => printCard(card.title, bodyRef.current)}>
            Print
          </Button>
        )}
      </Box>
      <Box ref={bodyRef}>
        <Markdown>{card.body}</Markdown>
      </Box>
    </Paper>
  );
};

export function WrappedSection({ wrapped }: { wrapped: Wrapped }) {
  const { year, content } = wrapped;
  // collapsed until the user opens it once; after that their last choice sticks
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(collapsedKey(year)) !== "0");

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(collapsedKey(year), next ? "1" : "0");
  };

  return (
    // the empty chat page is a fixed-height flex column that scrolls; without flexShrink: 0
    // this card is squeezed to the space left and clips its own content instead of scrolling
    <Paper sx={{ mt: 3, mb: 3, maxWidth: 800, width: "100%", overflow: "hidden", flexShrink: 0 }} elevation={2}>
      <Box
        onClick={toggle}
        sx={{
          px: 2,
          py: 1.5,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: "pointer",
          color: "common.white",
          background: "linear-gradient(120deg, #6a1b9a 0%, #d81b60 55%, #ff8f00 100%)",
        }}>
        <Typography variant="h6" component="h2">
          {content.title}
        </Typography>
        <IconButton
          size="small"
          aria-label={collapsed ? "Show wrapped" : "Hide wrapped"}
          sx={{ color: "inherit", transform: collapsed ? "none" : "rotate(180deg)", transition: "transform 0.2s" }}>
          <ExpandMoreIcon />
        </IconButton>
      </Box>
      <Collapse in={!collapsed}>
        <Box sx={{ p: 2, display: "flex", flexDirection: "column", gap: 2 }}>
          {content.intro && <Markdown>{content.intro}</Markdown>}
          {content.stats.length > 0 && (
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 1.5 }}>
              {content.stats.map((stat) => (
                <Paper key={stat.label} variant="outlined" sx={{ p: 1.5, textAlign: "center" }}>
                  <Typography variant="h5" fontWeight="bold" color="secondary">
                    {stat.value}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {stat.label}
                  </Typography>
                </Paper>
              ))}
            </Box>
          )}
          {content.cards.map((card) => (
            <Card key={card.title} card={card} />
          ))}
          {content.match && (
            <Paper variant="outlined" sx={{ p: 2, borderColor: "secondary.main", borderWidth: 2 }}>
              <Typography variant="overline" color="secondary">
                Match of the year
              </Typography>
              <Typography variant="h6">{content.match.name}</Typography>
              <Markdown>{content.match.body}</Markdown>
            </Paper>
          )}
        </Box>
      </Collapse>
    </Paper>
  );
}
