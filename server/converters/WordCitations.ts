import { inflateSync } from "node:zlib";
import { v4 as uuidv4 } from "uuid";
import type { CiteItem, CslItem } from "@shared/editor/lib/citations";
import { cleanCiteItems } from "@shared/editor/lib/citations";

/**
 * Live citations in a Word document, written by the Paperpile, Zotero or EndNote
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
        : parseInt(entity.slice(1), 10),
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
  const refId = item.source_id ?? item.citekey ?? item._id ?? uuidv4();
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
    }),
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
    /zotero\.org\/users\/\d+\/items\//.test(u),
  );
  const match = uri?.match(/users\/(\d+)\/items\/([A-Z0-9]+)/);
  const refId = match
    ? `${match[1]}/${match[2]}`
    : `zotero-${item.uris?.[0]?.split("/").pop() || uuidv4()}`;
  return {
    refId,
    csl: { ...item.itemData, id: refId },
    ...(match ? { source: "zotero" } : {}),
    ...(item.locator
      ? { locator: item.locator, label: item.label ?? "page" }
      : {}),
  };
}

/** An element's text in EndNote XML, without inner tags, or undefined. */
const endnoteText = (xml: string | undefined, tag: string) => {
  const inner = xml?.match(
    new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`),
  )?.[1];
  const text = inner && unescapeXml(inner.replace(/<[^>]+>/g, "")).trim();
  return text || undefined;
};

const endnoteTypes: Record<string, string> = {
  "Journal Article": "article-journal",
  "Electronic Article": "article-journal",
  Book: "book",
  "Edited Book": "book",
  "Book Section": "chapter",
  "Conference Proceedings": "paper-conference",
  "Conference Paper": "paper-conference",
  Thesis: "thesis",
  Report: "report",
  "Web Page": "webpage",
  "Magazine Article": "article-magazine",
  "Newspaper Article": "article-newspaper",
};

/**
 * Converts one EndNote `<Cite>`, with its full `<record>`, to a cite item.
 * EndNote has no API to link to, so the reference is a snapshot only.
 *
 * @param cite the `<Cite>` element's XML.
 * @returns the cite item.
 */
function fromEndNote(cite: string): CiteItem {
  const record = cite.match(/<record>([\s\S]*?)<\/record>/)?.[1] ?? "";
  const db = unescapeXml(record.match(/<key\b[^>]*db-id="([^"]+)"/)?.[1] ?? "");
  const refId = `endnote-${db}-${endnoteText(record, "rec-number") ?? endnoteText(cite, "RecNum")}`;
  const authors = (record.match(/<author\b[^>]*>[\s\S]*?<\/author>/g) ?? [])
    .map((a) => endnoteText(a, "author") ?? "")
    .filter(Boolean)
    .map((name) => {
      const [family, given] = name.split(/,\s*/, 2);
      return given === undefined ? { literal: name } : { family, given };
    });
  const year = parseInt(endnoteText(record, "year") ?? "", 10);
  const doi = endnoteText(record, "electronic-resource-num")?.replace(
    /^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/i,
    "",
  );
  const pmid = endnoteText(record, "accession-num");
  const pages = endnoteText(cite, "Pages");
  const csl: CslItem = {
    id: refId,
    type:
      endnoteTypes[record.match(/<ref-type\b[^>]*name="([^"]+)"/)?.[1] ?? ""] ??
      "article-journal",
    title: endnoteText(record, "title"),
    author: authors.length ? authors : undefined,
    "container-title":
      endnoteText(
        record.match(/<periodical>[\s\S]*?<\/periodical>/)?.[0],
        "full-title",
      ) ?? endnoteText(record, "secondary-title"),
    "container-title-short": endnoteText(
      record.match(/<periodical>[\s\S]*?<\/periodical>/)?.[0],
      "abbr-1",
    ),
    volume: endnoteText(record, "volume"),
    issue: endnoteText(record, "number"),
    page: endnoteText(record, "pages"),
    DOI: doi && /^10\./.test(doi) ? doi : undefined,
    PMID: pmid && /^\d+$/.test(pmid) ? pmid : undefined,
    ISBN: endnoteText(record, "isbn"),
    URL: endnoteText(record, "url"),
    issued: isNaN(year) ? undefined : { "date-parts": [[year]] },
  };
  return JSON.parse(
    JSON.stringify({
      refId,
      csl,
      ...(pages ? { locator: pages, label: "page" } : {}),
    }),
  );
}

/**
 * Reads a field code's cited references.
 *
 * @param code the field code, unescaped.
 * @param data the field's binary data (EndNote keeps long records there).
 * @returns the references, "bibliography", or undefined for other fields.
 */
function parseField(
  code: string,
  data = "",
): CiteItem[] | "bibliography" | undefined {
  const field = code.trim();
  if (/^ADDIN (paperpile_bibliography|ZOTERO_BIBL|EN\.REFLIST)\b/.test(field)) {
    return "bibliography";
  }
  try {
    if (/^ADDIN EN\.CITE\b/.test(field)) {
      const xml = field.includes("<EndNote>")
        ? field
        : Buffer.from(data.replace(/\s/g, ""), "base64").toString("utf8");
      const cites = xml.match(/<Cite\b[\s\S]*?<\/Cite>/g) ?? [];
      return cites.length ? cites.map(fromEndNote) : undefined;
    }
    if (field.startsWith("ADDIN paperpile_citation")) {
      const data = field.match(/<data>([\s\S]*?)<\/data>/)?.[1];
      const items = data
        ? (JSON.parse(
            inflateSync(Buffer.from(data, "base64")).toString("utf8"),
          ) as PaperpileWordItem[])
        : [];
      return items.length ? items.map(fromPaperpile) : undefined;
    }
    if (field.startsWith("ADDIN ZOTERO_ITEM")) {
      const json = JSON.parse(
        field.slice(field.indexOf("{"), field.lastIndexOf("}") + 1),
      ) as { citationItems?: ZoteroWordItem[] };
      const items = json.citationItems ?? [];
      return items.length ? items.map(fromZotero) : undefined;
    }
  } catch {
    // An unreadable field keeps its display text.
  }
  return undefined;
}

/** Cleans parsed references; a citation with none usable is not one. */
const cleanField = (parsed: ReturnType<typeof parseField>) => {
  if (parsed === undefined || parsed === "bibliography") {
    return parsed;
  }
  const items = cleanCiteItems(parsed);
  return items.length ? items : undefined;
};

/**
 * How far from a field to look for the run or paragraph around it. Searches
 * are bounded so that a file with many unclosed elements stays linear.
 */
const WINDOW = 65536;

/** Start of the element tag (e.g. `w:r`) that encloses position `at`, or -1. */
const openingBefore = (xml: string, tag: string, at: number) => {
  const from = Math.max(0, at - WINDOW);
  const near = xml.slice(from, at + 1);
  const found = Math.max(
    near.lastIndexOf(`<${tag}>`),
    near.lastIndexOf(`<${tag} `),
  );
  return found < 0 ? -1 : from + found;
};

/** End of the element (e.g. `</w:r>`) that encloses position `at`, or -1. */
const closingAfter = (xml: string, tag: string, at: number) => {
  const found = xml.slice(at, at + WINDOW).indexOf(`</${tag}>`);
  return found < 0 ? -1 : at + found + `</${tag}>`.length;
};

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
  citations = new Map<string, CiteItem[]>(),
): WordCitations {
  type Field = { begin: number; end: number; code: string; data: string };
  const found: Field[] = [];
  const stack: Field[] = [];
  const tokens =
    /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/?>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>|<w:fldData\b[^>]*>([\s\S]*?)<\/w:fldData>/g;
  for (let m = tokens.exec(xml); m; m = tokens.exec(xml)) {
    if (m[1] === "begin") {
      stack.push({ begin: m.index, end: -1, code: "", data: "" });
    } else if (m[1] === "end") {
      const field = stack.pop();
      if (field && !stack.length) {
        found.push({ ...field, end: m.index });
      }
    } else if (m[2] !== undefined && stack.length === 1) {
      stack[0].code += m[2];
    } else if (m[3] !== undefined && stack.length && !stack[0].data) {
      // EndNote writes the record on the field, or on a field nested in it.
      stack[0].data = m[3];
    }
  }

  // Each replacement is found on the original text, then the output is
  // built once: rebuilding the text per field is quadratic in the number of
  // fields, which a crafted file can make take minutes.
  const edits: { start: number; end: number; text: string }[] = [];
  let last = 0;
  for (const field of found) {
    const parsed = cleanField(parseField(unescapeXml(field.code), field.data));
    if (!parsed) {
      continue;
    }
    const tag = parsed === "bibliography" ? "w:p" : "w:r";
    const start = openingBefore(xml, tag, field.begin);
    const close = closingAfter(xml, tag, field.end);
    // ponytail: a citation split across paragraphs keeps its text.
    if (
      start < last ||
      close < 0 ||
      (tag === "w:r" && xml.slice(start, close).includes("</w:p>"))
    ) {
      continue;
    }
    let text = `<w:p><w:r><w:t>${BIBLIOGRAPHY}</w:t></w:r></w:p>`;
    if (parsed !== "bibliography") {
      const key = `${PLACEHOLDER}${citations.size}X`;
      citations.set(key, parsed);
      text = `<w:r><w:t>${key}</w:t></w:r>`;
    }
    last = close;
    edits.push({ start, end: close, text });
  }
  let out = "";
  let at = 0;
  for (const edit of edits) {
    out += xml.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  out += xml.slice(at);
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
        "g",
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
      },
    );
  }

  let document = extractWordCitations(parts.document, citations).xml;
  if (inlined.size) {
    // One pass over the note marks' runs (a run never contains another).
    document = document.replace(
      /<w:r\b(?:(?!<\/w:r>)[^])*?<w:(footnote|endnote)Reference\b[^>]*w:id="(\d+)"[^]*?<\/w:r>/g,
      (run: string, kind: string, id: string) =>
        inlined
          .get(`${kind}:${id}`)
          ?.map((key) => `<w:r><w:t>${key}</w:t></w:r>`)
          .join("") ?? run,
    );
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
  citations: Map<string, CiteItem[]>,
): string {
  return html
    .replace(
      new RegExp(`<p>${BIBLIOGRAPHY}</p>`, "g"),
      '<div class="bibliography"></div>',
    )
    .replace(
      // Citations side by side (¹²³) become one, which the style can
      // compress (¹⁻³). A reference cited twice in a row is kept once.
      new RegExp(`${PLACEHOLDER}\\d+X(\\s*${PLACEHOLDER}\\d+X)*`, "g"),
      (run) => {
        const items = (run.match(new RegExp(`${PLACEHOLDER}\\d+X`, "g")) ?? [])
          .flatMap((key) => citations.get(key) ?? [])
          .filter(
            (item, i, all) =>
              all.findIndex((o) => o.refId === item.refId) === i,
          );
        return items.length
          ? `<span class="citation" id="${uuidv4()}" data-items="${escapeAttribute(JSON.stringify(items))}"></span>`
          : run;
      },
    );
}
