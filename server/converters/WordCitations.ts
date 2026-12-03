import { inflateSync } from "node:zlib";
import { v4 as uuidv4 } from "uuid";
import type { CiteItem, CslItem } from "@shared/editor/lib/citations";

/**
 * Live citations in a Word document, written by the Paperpile or Zotero
 * add-in: each is a field whose code carries the cited references' data.
 * Mammoth keeps only a field's display text, so the fields are swapped for
 * placeholders before conversion and for citation nodes after it.
 */
export type WordCitations = {
  /** document.xml with each citation and bibliography field replaced. */
  xml: string;
  /** Each placeholder's cited references. */
  citations: Map<string, CiteItem[]>;
};

const PLACEHOLDER = "OUTLINECITATION";
const BIBLIOGRAPHY = `${PLACEHOLDER}BIBLIOGRAPHY`;

const unescapeXml = (text: string) =>
  text.replace(/&(#x?[0-9a-f]+|lt|gt|amp|quot|apos);/gi, (_m, entity) => {
    const named: Record<string, string> = {
      lt: "<",
      gt: ">",
      amp: "&",
      quot: '"',
      apos: "'",
    };
    if (entity[0] !== "#") {
      return named[entity.toLowerCase()];
    }
    return String.fromCodePoint(
      entity[1].toLowerCase() === "x"
        ? parseInt(entity.slice(2), 16)
        : parseInt(entity.slice(1), 10)
    );
  });

/** A reference in the Paperpile Word add-in's own schema (fields we use). */
type PaperpileWordItem = {
  _id?: string;
  source_id?: string;
  citekey?: string;
  pubtype?: string;
  title?: string;
  journal?: string;
  journalfull?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
  pmid?: string;
  pmc?: string;
  url?: string[] | string;
  published?: { year?: string; month?: string; day?: string };
  author?: { first?: string; last?: string }[];
};

const paperpileTypes: Record<string, string> = {
  PP_ARTICLE: "article-journal",
  PP_BOOK: "book",
  PP_CHAPTER: "chapter",
  PP_CONFERENCE: "paper-conference",
  PP_THESIS: "thesis",
  PP_REPORT: "report",
  PP_WEBPAGE: "webpage",
};

/**
 * Converts a Paperpile add-in item to a cite item, linked to the user's
 * Paperpile library when the item records its library id.
 *
 * @param item the add-in item.
 * @returns the cite item.
 */
function fromPaperpile(item: PaperpileWordItem): CiteItem {
  const refId = item.source_id ?? item.citekey ?? item._id ?? "";
  const date = [
    item.published?.year,
    item.published?.month,
    item.published?.day,
  ]
    .map((n) => parseInt(n ?? "", 10))
    .filter((n) => !isNaN(n));
  const csl: CslItem = {
    id: refId,
    type: paperpileTypes[item.pubtype ?? ""] ?? "article-journal",
    title: item.title,
    "citation-key": item.citekey,
    author: item.author?.map((person) => ({
      family: person.last ?? "",
      given: person.first,
    })),
    "container-title": item.journalfull ?? item.journal,
    "container-title-short": item.journal,
    volume: item.volume,
    issue: item.issue,
    page: item.pages,
    DOI: item.doi,
    PMID: item.pmid,
    PMCID: item.pmc,
    URL: Array.isArray(item.url) ? item.url[0] : item.url,
    issued: date.length ? { "date-parts": [date] } : undefined,
  };
  return JSON.parse(
    JSON.stringify({
      refId,
      csl,
      source: item.source_id ? "paperpile" : undefined,
    })
  );
}

/** One cited reference in a Zotero field's CSL_CITATION JSON. */
type ZoteroWordItem = {
  uris?: string[];
  itemData?: CslItem;
  locator?: string;
  label?: string;
};

/**
 * Converts a Zotero field item to a cite item, linked to the user's Zotero
 * library when it is a synced item (userID/itemKey).
 *
 * @param item the field item.
 * @returns the cite item.
 */
function fromZotero(item: ZoteroWordItem): CiteItem {
  const uri = item.uris?.find((u) =>
    /zotero\.org\/users\/\d+\/items\//.test(u)
  );
  const match = uri?.match(/users\/(\d+)\/items\/([A-Z0-9]+)/);
  const refId = match
    ? `${match[1]}/${match[2]}`
    : `zotero-${String(item.uris?.[0]?.split("/").pop() ?? item.itemData?.id)}`;
  return {
    refId,
    csl: { ...item.itemData, id: refId },
    ...(match ? { source: "zotero" } : {}),
    ...(item.locator
      ? { locator: item.locator, label: item.label ?? "page" }
      : {}),
  };
}

/**
 * Reads a field code's cited references.
 *
 * @param code the field code, unescaped.
 * @returns the references, "bibliography", or undefined for other fields.
 */
function parseField(code: string): CiteItem[] | "bibliography" | undefined {
  const field = code.trim();
  if (/^ADDIN (paperpile_bibliography|ZOTERO_BIBL)\b/.test(field)) {
    return "bibliography";
  }
  try {
    if (field.startsWith("ADDIN paperpile_citation")) {
      const data = field.match(/<data>([\s\S]*?)<\/data>/)?.[1];
      const items = data
        ? (JSON.parse(
            inflateSync(Buffer.from(data, "base64")).toString("utf8")
          ) as PaperpileWordItem[])
        : [];
      return items.length ? items.map(fromPaperpile) : undefined;
    }
    if (field.startsWith("ADDIN ZOTERO_ITEM")) {
      const json = JSON.parse(
        field.slice(field.indexOf("{"), field.lastIndexOf("}") + 1)
      ) as { citationItems?: ZoteroWordItem[] };
      const items = json.citationItems ?? [];
      return items.length ? items.map(fromZotero) : undefined;
    }
  } catch {
    // An unreadable field keeps its display text.
  }
  return undefined;
}

/** Start of the element tag (e.g. `w:r`) that encloses position `at`. */
const openingBefore = (xml: string, tag: string, at: number) =>
  Math.max(xml.lastIndexOf(`<${tag}>`, at), xml.lastIndexOf(`<${tag} `, at));

/**
 * Replaces each Paperpile or Zotero field in document.xml with a placeholder:
 * a run for a citation, a paragraph for the bibliography (whose entries are
 * dropped, as Outline formats its own).
 *
 * @param xml the document.xml (or footnotes.xml) text.
 * @param citations collects the references for each placeholder; pass the
 *   same map for every part of one document.
 * @returns the rewritten xml and the references for each placeholder.
 */
export function extractWordCitations(
  xml: string,
  citations = new Map<string, CiteItem[]>()
): WordCitations {
  type Field = { begin: number; end: number; code: string };
  const found: Field[] = [];
  const stack: Field[] = [];
  const tokens =
    /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/?>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g;
  for (let m = tokens.exec(xml); m; m = tokens.exec(xml)) {
    if (m[1] === "begin") {
      stack.push({ begin: m.index, end: -1, code: "" });
    } else if (m[1] === "end") {
      const field = stack.pop();
      if (field && !stack.length) {
        found.push({ ...field, end: m.index });
      }
    } else if (m[2] !== undefined && stack.length === 1) {
      stack[0].code += m[2];
    }
  }

  // From the last field back, so earlier positions stay valid.
  let out = xml;
  for (const field of found.reverse()) {
    const parsed = parseField(unescapeXml(field.code));
    if (!parsed) {
      continue;
    }
    if (parsed === "bibliography") {
      const start = openingBefore(out, "w:p", field.begin);
      const close = out.indexOf("</w:p>", field.end);
      if (start < 0 || close < 0) {
        continue;
      }
      out =
        out.slice(0, start) +
        `<w:p><w:r><w:t>${BIBLIOGRAPHY}</w:t></w:r></w:p>` +
        out.slice(close + "</w:p>".length);
      continue;
    }
    const start = openingBefore(out, "w:r", field.begin);
    const close = out.indexOf("</w:r>", field.end);
    // ponytail: a citation split across paragraphs keeps its text.
    if (start < 0 || close < 0 || out.slice(start, close).includes("</w:p>")) {
      continue;
    }
    const key = `${PLACEHOLDER}${citations.size}X`;
    citations.set(key, parsed);
    out =
      out.slice(0, start) +
      `<w:r><w:t>${key}</w:t></w:r>` +
      out.slice(close + "</w:r>".length);
  }
  return { xml: out, citations };
}

/** The parts of a Word document that can hold citation fields. */
export type WordParts = {
  document: string;
  footnotes?: string;
  endnotes?: string;
};

/**
 * Replaces the citation fields in a document's text, footnotes and endnotes.
 * A note that holds only citations, as a note style (e.g. Chicago notes)
 * writes them, is removed and its citations put where its mark was, as
 * Outline has no notes; a note with other text keeps it.
 *
 * @param parts the document's xml parts.
 * @returns the rewritten parts and the references for each placeholder.
 */
export function extractWordCitationParts(parts: WordParts): WordParts & {
  citations: Map<string, CiteItem[]>;
} {
  const citations = new Map<string, CiteItem[]>();
  const inlined = new Map<string, string[]>(); // "footnote:1" → placeholders
  const notes: Partial<WordParts> = {};
  for (const kind of ["footnote", "endnote"] as const) {
    const xml = parts[`${kind}s`];
    if (!xml) {
      continue;
    }
    notes[`${kind}s`] = extractWordCitations(xml, citations).xml.replace(
      new RegExp(
        `<w:${kind}\\b[^>]*w:id="(\\d+)"[^>]*>([\\s\\S]*?)</w:${kind}>`,
        "g"
      ),
      (note: string, id: string, body: string) => {
        const keys = body.match(new RegExp(`${PLACEHOLDER}\\d+X`, "g"));
        const text = (body.match(/<w:t\b[^>]*>([^<]*)<\/w:t>/g) ?? [])
          .map((t) => t.replace(/<[^>]+>/g, ""))
          .join("")
          .replace(new RegExp(`${PLACEHOLDER}\\d+X`, "g"), "")
          .trim();
        if (!keys || text) {
          return note;
        }
        inlined.set(`${kind}:${id}`, keys);
        return "";
      }
    );
  }

  let document = extractWordCitations(parts.document, citations).xml;
  for (const [note, keys] of inlined) {
    const [kind, id] = note.split(":");
    const at = document.search(
      new RegExp(`<w:${kind}Reference\\b[^>]*w:id="${id}"`)
    );
    const start = at < 0 ? -1 : openingBefore(document, "w:r", at);
    const close = at < 0 ? -1 : document.indexOf("</w:r>", at);
    if (start < 0 || close < 0) {
      continue;
    }
    document =
      document.slice(0, start) +
      keys.map((key) => `<w:r><w:t>${key}</w:t></w:r>`).join("") +
      document.slice(close + "</w:r>".length);
  }
  return { document, ...notes, citations };
}

const escapeAttribute = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/**
 * Puts citation and bibliography elements, as the editor parses them, where
 * the placeholders ended up in the converted HTML.
 *
 * @param html the HTML from mammoth.
 * @param citations the placeholders' references.
 * @returns the HTML with live citations.
 */
export function insertWordCitations(
  html: string,
  citations: Map<string, CiteItem[]>
): string {
  return html
    .replace(
      new RegExp(`<p>${BIBLIOGRAPHY}</p>`, "g"),
      '<div class="bibliography"></div>'
    )
    .replace(
      // Citations side by side (¹²³) become one, which the style can
      // compress (¹⁻³). A reference cited twice in a row is kept once.
      new RegExp(`${PLACEHOLDER}\\d+X(\\s*${PLACEHOLDER}\\d+X)*`, "g"),
      (run) => {
        const items = (run.match(new RegExp(`${PLACEHOLDER}\\d+X`, "g")) ?? [])
          .flatMap((key) => citations.get(key) ?? [])
          .filter(
            (item, i, all) => all.findIndex((o) => o.refId === item.refId) === i
          );
        return items.length
          ? `<span class="citation" id="${uuidv4()}" data-items="${escapeAttribute(JSON.stringify(items))}"></span>`
          : run;
      }
    );
}
