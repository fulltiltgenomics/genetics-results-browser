import type { Root, Element } from "hast";
import { linkifyNames, nameAlternation } from "./linkifyNames";

/**
 * rehype plugin: turns a prose mention of a file the turn produced into a link to it.
 *
 * A message carries its artifacts as `[FILE:...]` / `[IMAGE:...]` markers, which
 * MessageContent renders as a download control at the point the marker sits — usually right
 * after the tool call that wrote the file, far above the narration that names it. The
 * narration then says "per-locus table: `foo.csv`" and that text is inert, so a reader who
 * scrolled past the control has no way back to the bytes. Every mention of a name the
 * message actually carries becomes a control of its own.
 *
 * Deliberately NOT the same skip list as linkifyViews: an inline `code` span is the form the
 * model writes a file name in most often, so `code` is walked. `pre` is not, because a code
 * block is the analysis source, which contains the same name as a string literal.
 */

const SKIP_TAGS = new Set(["a", "pre"]);

export const ARTIFACT_HREF_PREFIX = "#artifact/";

/** the artifact name back out of a href this plugin wrote, or null for any other link */
export const artifactNameFromHref = (href: string | undefined): string | null => {
  if (!href || !href.startsWith(ARTIFACT_HREF_PREFIX)) return null;
  const encoded = href.slice(ARTIFACT_HREF_PREFIX.length);
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
};

function _buildRegex(names: string[]): RegExp | null {
  if (names.length === 0) return null;
  // a file name is mostly word characters plus `.`/`-`/`_`, so \b would fire inside
  // `other_foo.csv` and inside a path segment; the guards are the characters a name is
  // built from, which makes a match the WHOLE token or nothing
  return new RegExp(`(?<![\\w./-])(${nameAlternation(names)})(?![\\w./-])`, "g");
}

function _makeLinkElement(name: string): Element {
  return {
    type: "element",
    tagName: "a",
    properties: {
      href: `${ARTIFACT_HREF_PREFIX}${encodeURIComponent(name)}`,
      className: ["artifact-link"],
      "data-artifact-name": name,
    },
    children: [{ type: "text", value: name }],
  };
}

/** plugin factory; `names` are the artifacts this message carries, decoded */
export function linkifyArtifactsPlugin(names: string[]) {
  const regex = _buildRegex(names);
  const nameSet = new Set(names);

  return () => (tree: Root) => {
    if (!regex) return;
    linkifyNames(tree, regex, nameSet, SKIP_TAGS, _makeLinkElement);
  };
}
