import type { Root, Element } from "hast";
import { linkifyNames, nameAlternation } from "./linkifyNames";

// tags whose descendants should not be linkified (already a link or code-formatted)
const SKIP_TAGS = new Set(["a", "code", "pre"]);

function _buildRegex(viewNames: string[]): RegExp | null {
  if (viewNames.length === 0) return null;
  // optional .column suffix; \b on both sides to avoid partial matches inside identifiers
  return new RegExp(`\\b(${nameAlternation(viewNames)})(\\.[A-Za-z_][A-Za-z0-9_]*)?\\b`, "g");
}

function _makeLinkElement(viewName: string, matchedText: string): Element {
  return {
    type: "element",
    tagName: "a",
    properties: {
      href: `#schema/${viewName}`,
      className: ["schema-link"],
      "data-schema-view": viewName,
    },
    children: [{ type: "text", value: matchedText }],
  };
}

/**
 * rehype plugin factory: linkifies bare mentions of known SQL view names in markdown.
 *
 * Matches `view_name` and `view_name.column` tokens. The whole token becomes a link to
 * `#schema/<view_name>`. Text inside <a>, <code>, and <pre> is skipped so we don't double-wrap
 * links or rewrite code samples.
 *
 * Pass the dynamic list of view names from useSchema(); fall back to the hardcoded set in the
 * caller if the schema is still loading.
 *
 * Known limitation: clicking the same link twice in a row does not refire 'hashchange' because
 * the hash doesn't change. useSchemaHashRoute relies on hashchange, so a repeat click is a no-op
 * if the drawer was closed between clicks via a different code path. Acceptable for now.
 */
export function linkifyViewsPlugin(viewNames: string[]) {
  const regex = _buildRegex(viewNames);
  const viewSet = new Set(viewNames);

  return () => (tree: Root) => {
    if (!regex) return;
    linkifyNames(tree, regex, viewSet, SKIP_TAGS, _makeLinkElement);
  };
}
