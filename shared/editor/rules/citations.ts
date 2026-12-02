import type MarkdownIt from "markdown-it";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";

/** One cited reference parsed from pandoc syntax, e.g. `@smith2020, p. 4`. */
export type ParsedCite = {
  key: string;
  label?: string;
  locator?: string;
};

/** The line that marks where the bibliography goes. */
export const BIBLIOGRAPHY_MARKER = "[bibliography]";

const keyRegex = /^@([\w][\w:.#$%&\-+?<>~/]*)/;

/** Locator labels we recognize, mapped to CSL locator terms. */
const labels: Record<string, string> = {
  p: "page",
  "p.": "page",
  pp: "page",
  "pp.": "page",
  page: "page",
  chap: "chapter",
  "chap.": "chapter",
  chapter: "chapter",
  fig: "figure",
  "fig.": "figure",
  figure: "figure",
  sec: "section",
  "sec.": "section",
  section: "section",
  vol: "volume",
  "vol.": "volume",
  volume: "volume",
};

/** Reverse of `labels`, used when serializing. */
export const labelAbbreviations: Record<string, string> = {
  page: "p.",
  chapter: "chap.",
  figure: "fig.",
  section: "sec.",
  volume: "vol.",
};

/**
 * Parses the inside of a pandoc citation, e.g. `@a; @b, p. 4`.
 *
 * @param body the text between `[` and `]`.
 * @returns the cites, or undefined if this is not a citation.
 */
export function parseCitationBody(body: string): ParsedCite[] | undefined {
  const cites: ParsedCite[] = [];
  for (const part of body.split(";")) {
    const match = keyRegex.exec(part.trim());
    if (!match) {
      return undefined;
    }
    // Trailing punctuation belongs to the sentence, not the key.
    const key = match[1].replace(/[.:,]+$/, "");
    const rest = part
      .trim()
      .slice(1 + key.length)
      .replace(/^,\s*/, "")
      .trim();
    const cite: ParsedCite = { key };
    if (rest) {
      const [first, ...more] = rest.split(/\s+/);
      const label = labels[first.toLowerCase()];
      if (label && more.length) {
        cite.label = label;
        cite.locator = more.join(" ");
      } else {
        cite.label = "page";
        cite.locator = rest;
      }
    }
    cites.push(cite);
  }
  return cites.length ? cites : undefined;
}

function citationInline(state: StateInline, silent: boolean) {
  const start = state.pos;
  if (
    state.src.charCodeAt(start) !== 0x5b /* [ */ ||
    state.src.charCodeAt(start + 1) !== 0x40 /* @ */
  ) {
    return false;
  }
  const end = state.src.indexOf("]", start);
  if (end === -1 || end > state.posMax) {
    return false;
  }
  // `[@user](url)` is a link, not a citation.
  if (state.src.charCodeAt(end + 1) === 0x28 /* ( */) {
    return false;
  }
  const cites = parseCitationBody(state.src.slice(start + 1, end));
  if (!cites) {
    return false;
  }
  if (!silent) {
    const token = state.push("citation", "", 0);
    token.meta = { cites };
  }
  state.pos = end + 1;
  return true;
}

function bibliographyBlock(
  state: StateBlock,
  startLine: number,
  _endLine: number,
  silent: boolean
) {
  const pos = state.bMarks[startLine] + state.tShift[startLine];
  const max = state.eMarks[startLine];
  if (state.src.slice(pos, max).trim() !== BIBLIOGRAPHY_MARKER) {
    return false;
  }
  if (!silent) {
    const token = state.push("bibliography", "", 0);
    token.map = [startLine, startLine + 1];
  }
  state.line = startLine + 1;
  return true;
}

/**
 * Parses pandoc citations (`[@key1; @key2, p. 4]`) and the bibliography
 * marker line (`[bibliography]`).
 *
 * @param md the markdown-it instance.
 */
export default function citations(md: MarkdownIt) {
  md.inline.ruler.before("link", "citation", citationInline);
  md.block.ruler.before("paragraph", "bibliography", bibliographyBlock);
}
