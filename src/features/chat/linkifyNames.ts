import type { Root, Element, Text, ElementContent, RootContent, Parent } from "hast";

function _escapeForRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** regex alternation of the names, longest first so a name wins over one it starts with */
export function nameAlternation(names: string[]): string {
  return [...names]
    .sort((a, b) => b.length - a.length)
    .map(_escapeForRegex)
    .join("|");
}

type MakeLink = (name: string, matchedText: string) => Element;

// replace text node `node` (child at `index` of `parent`) with a mix of text and link nodes;
// returns how many children now stand in its place so the caller can step over them
function _replaceTextNode(
  parent: Parent,
  index: number,
  text: string,
  regex: RegExp,
  names: Set<string>,
  makeLink: MakeLink,
): number {
  regex.lastIndex = 0;
  const replacements: Array<Text | Element> = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const name = match[1];
    if (!names.has(name)) continue;
    if (match.index > cursor) {
      replacements.push({ type: "text", value: text.slice(cursor, match.index) });
    }
    replacements.push(makeLink(name, match[0]));
    cursor = match.index + match[0].length;
  }

  if (replacements.length === 0) return 1;

  if (cursor < text.length) {
    replacements.push({ type: "text", value: text.slice(cursor) });
  }

  // cast through unknown because hast's permitted content type differs per parent
  (parent.children as unknown as Array<Text | Element>).splice(index, 1, ...replacements);
  return replacements.length;
}

/**
 * Turns every match of `regex` whose first group is one of `names` into the element `makeLink`
 * builds for it, in all text under `node` except inside `skipTags`. `regex` must be global.
 */
export function linkifyNames(
  node: Root | Element,
  regex: RegExp,
  names: Set<string>,
  skipTags: Set<string>,
  makeLink: MakeLink,
): void {
  const children = node.children as Array<ElementContent | RootContent>;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.type === "text") {
      // step over what was inserted: text that will not match again, or links just made
      i += _replaceTextNode(node, i, child.value, regex, names, makeLink) - 1;
    } else if (child.type === "element") {
      if (skipTags.has(child.tagName)) continue;
      linkifyNames(child, regex, names, skipTags, makeLink);
    }
  }
}
