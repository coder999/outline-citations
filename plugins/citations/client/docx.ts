import { strToU8, zipSync, zlibSync } from "fflate";
import { v4 as uuidv4 } from "uuid";
import type {
  BibliographyEntry,
  CiteItem,
  CslItem,
  Run,
} from "@shared/editor/lib/citations";
import {
  canonicalRefIds,
  citeKey,
  cleanCiteItems,
} from "@shared/editor/lib/citations";
import enUS from "../shared/csl/locales-en-US.xml?raw";
import { format, loadEngine, toEngineCites } from "./engine";
import type { EngineCite, EngineOutput } from "./engine";
import { loadStyle } from "./loadStyle";

/** How citations are written into the .docx. */
export enum CitationFieldMode {
  /** Fields the Paperpile Word add-in can refresh and restyle. */
  Paperpile = "paperpile",
  /** Fields the Zotero Word plugin can refresh and restyle. */
  Zotero = "zotero",
  /** Fields EndNote's Cite While You Write can refresh and restyle. */
  EndNote = "endnote",
  /** Formatted text only. */
  Plain = "plain",
}

/** A ProseMirror node as stored in `document.data`. */
type PMNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
};

type Options = {
  /** The document title, written as the first paragraph. */
  title: string;
  /** The document's ProseMirror JSON. */
  doc: PMNode;
  /** The CSL style id the document renders with. */
  styleId: string;
  /** The style's display name, for Paperpile's style setting. */
  styleTitle: string;
  mode: CitationFieldMode;
  /** Loads an image for embedding; defaults to fetching it in the browser. */
  loadImage?: (src: string) => Promise<LoadedImage | undefined>;
};

/** An image's bytes, as PNG, JPEG or GIF, and its size in pixels. */
export type LoadedImage = {
  data: Uint8Array;
  extension: "png" | "jpeg" | "gif";
  width: number;
  height: number;
};

/**
 * Fetches an image with the user's session and reads its size. Formats Word
 * may not show (SVG, WebP) are redrawn as PNG.
 *
 * @param src the image's URL.
 * @returns the image, or undefined if it cannot be loaded.
 */
async function fetchImage(src: string): Promise<LoadedImage | undefined> {
  try {
    const res = await fetch(src);
    if (!res.ok) {
      return undefined;
    }
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const native = {
      "image/png": "png",
      "image/jpeg": "jpeg",
      "image/gif": "gif",
    } as const;
    const extension = native[blob.type as keyof typeof native];
    if (extension) {
      bitmap.close();
      return {
        data: new Uint8Array(await blob.arrayBuffer()),
        extension,
        width,
        height,
      };
    }
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    bitmap.close();
    const png = await canvas.convertToBlob({ type: "image/png" });
    return {
      data: new Uint8Array(await png.arrayBuffer()),
      extension: "png",
      width,
      height,
    };
  } catch {
    return undefined;
  }
}

/** Each image's `src` in the document. */
function imageSources(node: PMNode, out = new Set<string>()): Set<string> {
  if (node.type === "image" && typeof node.attrs?.src === "string") {
    out.add(node.attrs.src);
  }
  node.content?.forEach((child) => imageSources(child, out));
  return out;
}

/** EMUs per pixel at 96 dpi, and the text width of a Letter page with 1" margins. */
const EMU_PER_PX = 9525;
const MAX_WIDTH_EMU = 6.5 * 914400;

const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (text: string) => esc(text).replace(/"/g, "&quot;");

/** Text properties for a run. */
type RunProps = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  sup?: boolean;
  sub?: boolean;
  smallCaps?: boolean;
  code?: boolean;
  highlight?: boolean;
  /** Spelling and grammar checks skip it, as add-in fields do. */
  noProof?: boolean;
  style?: string;
};

function run(text: string, props: RunProps = {}): string {
  const rPr = [
    props.style ? `<w:rStyle w:val="${props.style}"/>` : "",
    props.noProof ? "<w:noProof/>" : "",
    props.code ? `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>` : "",
    props.bold ? "<w:b/>" : "",
    props.italic ? "<w:i/>" : "",
    props.strike ? "<w:strike/>" : "",
    props.smallCaps ? "<w:smallCaps/>" : "",
    props.highlight ? `<w:highlight w:val="yellow"/>` : "",
    props.underline ? `<w:u w:val="single"/>` : "",
    props.sup ? `<w:vertAlign w:val="superscript"/>` : "",
    props.sub ? `<w:vertAlign w:val="subscript"/>` : "",
  ].join("");
  // Line breaks inside text become <w:br/>.
  const body = text
    .split("\n")
    .map((part) => `<w:t xml:space="preserve">${esc(part)}</w:t>`)
    .join("<w:br/>");
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}${body}</w:r>`;
}

/** Engine runs (italic, superscript, ...) as Word runs. */
const engineRuns = (runs: Run[], extra: RunProps = {}) =>
  runs
    .map((r) =>
      run(r.text, {
        ...extra,
        italic: r.italic,
        bold: r.bold,
        sup: r.sup,
        sub: r.sub,
        smallCaps: r.smallCaps,
        underline: r.underline,
      }),
    )
    .join("");

const plainText = (runs: Run[]) => runs.map((r) => r.text).join("");

/** The parts of a Word complex field, so it can span paragraphs. */
function fieldParts(instr: string) {
  return {
    begin:
      `<w:r><w:fldChar w:fldCharType="begin" w:fldLock="1"/></w:r>` +
      `<w:r><w:instrText xml:space="preserve">${esc(instr)}</w:instrText></w:r>` +
      `<w:r><w:fldChar w:fldCharType="separate"/></w:r>`,
    end: `<w:r><w:fldChar w:fldCharType="end"/></w:r>`,
  };
}

const field = (instr: string, result: string) => {
  const { begin, end } = fieldParts(instr);
  return begin + result + end;
};

const base64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

const randomId = (length: number, alphabet: string) =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(length)),
    (n) => alphabet[n % alphabet.length],
  ).join("");

// ponytail: only PP_ARTICLE was seen in a real add-in file; the others are
// guesses. A reference from the library also carries source_id, which the
// add-in uses on refresh.
const paperpileTypes: Record<string, string> = {
  "article-journal": "PP_ARTICLE",
  article: "PP_ARTICLE",
  book: "PP_BOOK",
  chapter: "PP_BOOK_CHAPTER",
  "paper-conference": "PP_CONFERENCE_PAPER",
  thesis: "PP_THESIS",
  report: "PP_REPORT",
  webpage: "PP_WEBPAGE",
};

/**
 * Converts a CSL item to the Paperpile Word add-in's item schema, built from
 * scratch (never copying an add-in's own ids, which carry the owner's email).
 *
 * @param item the cited reference.
 * @returns the add-in item.
 */
export function toPaperpileItem(item: CiteItem): Record<string, unknown> {
  const csl = item.csl ?? { id: item.refId };
  const people =
    (csl.author as
      { family?: string; given?: string; literal?: string }[] | undefined) ??
    [];
  const [year, month, day] =
    (csl.issued as { "date-parts"?: number[][] } | undefined)?.[
      "date-parts"
    ]?.[0] ?? [];
  const pad = (n?: number) => (n ? String(n).padStart(2, "0") : undefined);
  const out: Record<string, unknown> = {
    _id: uuidv4(),
    source_id: item.source === "paperpile" ? item.refId : undefined,
    citekey: citeKey(item),
    pubtype: paperpileTypes[String(csl.type)] ?? "PP_ARTICLE",
    title: csl.title,
    journal: csl["container-title-short"] ?? csl["container-title"],
    journalfull: csl["container-title"],
    volume: csl.volume,
    issue: csl.issue,
    pages: csl.page,
    doi: csl.DOI,
    pmid: csl.PMID,
    url: csl.URL,
    published: year
      ? { year: String(year), month: pad(month), day: pad(day) }
      : undefined,
    author: people.map((p) => {
      const first = p.given ?? "";
      const last = p.family ?? p.literal ?? "";
      const initials = first
        .split(/[\s.-]+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join("");
      return {
        first,
        last,
        initials,
        formatted: initials ? `${last} ${initials}` : last,
      };
    }),
  };
  return JSON.parse(JSON.stringify(out)); // drops undefined
}

/**
 * Links a reference cited from Zotero back to its library item; others are
 * embedded only.
 *
 * @param item the cited reference.
 * @returns the item's Zotero URI, if it came from a Zotero library.
 */
const zoteroUri = (item: CiteItem) => {
  const match =
    item.source === "zotero" && item.refId.match(/^(\d+)\/([A-Z0-9]{8})$/);
  return match ? [`http://zotero.org/users/${match[1]}/items/${match[2]}`] : [];
};

/**
 * Paperpile's own ids for the styles it curates; every other style keeps its
 * CSL repository id. From Paperpile's style catalog (csl-data.json in the
 * desktop app's data folder), read 2026-12-02. Note pp-apa is APA 6th.
 */
const paperpileCurated: Record<string, [id: string, file: string]> = {
  apa: ["pp-apa7", "apa-7th-edition"],
  "chicago-author-date": ["pp-chicago-author-date", "chicago-author-date"],
  "chicago-notes-bibliography": [
    "pp-chicago-fullnote-bibliography",
    "chicago-fullnote-bibliography",
  ],
  "harvard-cite-them-right": ["pp-harvard-cite-them-right", "harvard1"],
  ieee: ["pp-ieee", "ieee"],
  "modern-language-association": [
    "pp-mla9",
    "modern-language-association-9th-edition",
  ],
};

/**
 * The style settings Paperpile's Word add-in reads.
 *
 * @param styleId the CSL style id.
 * @returns the paperpile-styleId and paperpile-styleFile document variables.
 */
export function paperpileStyle(styleId: string) {
  // ponytail: a dependent style (e.g. jama) gets its own file name, where
  // Paperpile lists its parent's; the add-in looks styles up by id.
  const [id, file] = paperpileCurated[styleId] ?? [styleId, styleId];
  return {
    "paperpile-styleFile": `${file}.csl`,
    "paperpile-styleId": id,
  };
}

/** EndNote's reference type name and number for a CSL type. */
const endnoteTypes: Record<string, [string, number]> = {
  "article-journal": ["Journal Article", 17],
  book: ["Book", 6],
  chapter: ["Book Section", 5],
  "paper-conference": ["Conference Proceedings", 10],
  thesis: ["Thesis", 32],
  report: ["Report", 27],
  webpage: ["Web Page", 12],
  "article-magazine": ["Magazine Article", 19],
  "article-newspaper": ["Newspaper Article", 23],
};

/**
 * A reference as an EndNote `<Cite>` with its full record, which EndNote
 * keeps in the document as a "traveling library". A reference imported
 * from EndNote keeps its library id and record number, so EndNote matches
 * it to the user's own record.
 *
 * @param item the cited reference.
 * @param recNum the record number to use when it has none.
 * @param dbId the library id to use when it has none.
 * @returns the `<Cite>` XML.
 */
export function toEndNoteCite(
  item: CiteItem,
  recNum: number,
  dbId: string,
): string {
  const csl = (item.csl ?? {}) as Record<string, unknown>;
  const own = item.refId.match(/^endnote-(.+)-(\d+)$/);
  const db = own?.[1] ?? dbId;
  const num = own?.[2] ?? String(recNum);
  const str = (key: string) =>
    typeof csl[key] === "string" || typeof csl[key] === "number"
      ? esc(String(csl[key]))
      : "";
  const tag = (name: string, value: string) =>
    value ? `<${name}>${value}</${name}>` : "";
  const authors = ((csl.author as CslName[] | undefined) ?? []).map((a) =>
    esc(a.literal ?? [a.family, a.given].filter(Boolean).join(", ")),
  );
  const year = String(
    (csl.issued as { "date-parts"?: number[][] } | undefined)?.[
      "date-parts"
    ]?.[0]?.[0] ?? "",
  );
  const [typeName, typeNum] =
    endnoteTypes[String(csl.type)] ?? endnoteTypes["article-journal"];
  const record =
    `<record><rec-number>${num}</rec-number>` +
    `<foreign-keys><key app="EN" db-id="${attr(db)}">${num}</key></foreign-keys>` +
    `<ref-type name="${typeName}">${typeNum}</ref-type>` +
    tag(
      "contributors",
      tag("authors", authors.map((a) => `<author>${a}</author>`).join("")),
    ) +
    tag(
      "titles",
      tag("title", str("title")) +
        tag("secondary-title", str("container-title")),
    ) +
    tag(
      "periodical",
      tag("full-title", str("container-title")) +
        tag("abbr-1", str("container-title-short")),
    ) +
    tag("pages", str("page")) +
    tag("volume", str("volume")) +
    tag("number", str("issue")) +
    tag("dates", tag("year", year)) +
    tag("isbn", str("ISBN")) +
    tag("accession-num", str("PMID")) +
    tag("electronic-resource-num", str("DOI")) +
    tag("urls", tag("related-urls", tag("url", str("URL")))) +
    `</record>`;
  const first = (csl.author as CslName[] | undefined)?.[0];
  return (
    `<Cite>` +
    tag("Author", esc(first?.family ?? first?.literal ?? "")) +
    tag("Year", year) +
    `<RecNum>${num}</RecNum>` +
    tag("Pages", item.locator ? esc(item.locator) : "") +
    record +
    `</Cite>`
  );
}

type CslName = { family?: string; given?: string; literal?: string };

/** Field writers for one export mode. */
type FieldWriter = {
  citation: (items: CiteItem[], runs: Run[]) => string;
  bibliography: () => { instr: string } | undefined;
  docVars: () => Record<string, string>;
};

function fieldWriter(options: Options): FieldWriter {
  switch (options.mode) {
    case CitationFieldMode.Paperpile:
      return {
        citation: (items, runs) => {
          const pp = items.map(toPaperpileItem);
          const blob = base64(
            zlibSync(strToU8(JSON.stringify(pp)), { level: 9 }),
          );
          const clusterId = Array.from(
            { length: 4 },
            () =>
              randomId(1, "ABCDEFGHIJKLMNOPQRSTUVWXYZ") +
              randomId(3, "0123456789"),
          ).join("");
          const instr =
            `ADDIN paperpile_citation <clusterId>${clusterId}</clusterId><metadata>` +
            pp
              .map((i) => `<citation><id>${String(i._id)}</id></citation>`)
              .join("") +
            `</metadata><data>${blob}</data> \\* MERGEFORMAT`;
          return field(instr, engineRuns(runs, { noProof: true }));
        },
        bibliography: () => ({
          instr:
            "ADDIN paperpile_bibliography <pp-bibliography><first-reference-indices><formatting>1</formatting><space-after>1</space-after></first-reference-indices></pp-bibliography> \\* MERGEFORMAT",
        }),
        docVars: () => ({
          "paperpile-clusterType": "normal",
          "paperpile-doc-id": randomId(
            16,
            "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
          ),
          "paperpile-doc-name": options.title.slice(0, 200) || "Document",
          "paperpile-includeDoi": "false",
          ...paperpileStyle(options.styleId),
          "paperpile-styleLabel": options.styleTitle,
          "paperpile-styleLocale": "en-US",
        }),
      };
    case CitationFieldMode.Zotero: {
      // Zotero numbers items within the document.
      const numbers = new Map<string, number>();
      return {
        citation: (items, runs) => {
          const text = plainText(runs);
          const json = {
            citationID: randomId(8, "abcdefghijklmnopqrstuvwxyz0123456789"),
            properties: {
              formattedCitation: text,
              plainCitation: text,
              noteIndex: 0,
            },
            citationItems: items.map((item) => {
              if (!numbers.has(item.refId)) {
                numbers.set(item.refId, numbers.size + 1);
              }
              const id = numbers.get(item.refId)!;
              return {
                id,
                uris: zoteroUri(item),
                itemData: { ...item.csl, id },
                ...(item.locator
                  ? { locator: item.locator, label: item.label ?? "page" }
                  : {}),
              };
            }),
            schema:
              "https://github.com/citation-style-language/schema/raw/master/csl-citation.json",
          };
          return field(
            `ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify(json)}`,
            engineRuns(runs),
          );
        },
        bibliography: () => ({
          instr: `ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY`,
        }),
        docVars: () => {
          const pref =
            `<data data-version="3" zotero-version="7.0"><session id="${randomId(8, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefgh0123456789")}"/>` +
            `<style id="http://www.zotero.org/styles/${options.styleId}" hasBibliography="1" bibliographyStyleHasBeenSet="1"/>` +
            `<prefs><pref name="fieldType" value="Field"/></prefs></data>`;
          // Word limits a document variable to 255 characters.
          const vars: Record<string, string> = {};
          for (let i = 0; i * 255 < pref.length; i++) {
            vars[`ZOTERO_PREF_${i + 1}`] = pref.slice(i * 255, (i + 1) * 255);
          }
          return vars;
        },
      };
    }
    case CitationFieldMode.EndNote: {
      // Record numbers and a library id for references not from EndNote.
      const numbers = new Map<string, number>();
      const dbId = randomId(36, "abcdefghijklmnopqrstuvwxyz0123456789");
      return {
        citation: (items, runs) => {
          const cites = items.map((item) => {
            if (!numbers.has(item.refId)) {
              numbers.set(item.refId, numbers.size + 1);
            }
            return toEndNoteCite(item, numbers.get(item.refId)!, dbId);
          });
          const display = `<DisplayText>${esc(plainText(runs))}</DisplayText>`;
          // EndNote puts the display text in the first Cite.
          const xml = `<EndNote>${cites
            .map((c, i) =>
              i ? c : c.replace(/<record>/, `${display}<record>`),
            )
            .join("")}</EndNote>`;
          return field(`ADDIN EN.CITE ${xml}`, engineRuns(runs));
        },
        bibliography: () => ({ instr: "ADDIN EN.REFLIST" }),
        docVars: () => ({}),
      };
    }
    default:
      return {
        citation: (_items, runs) => engineRuns(runs),
        bibliography: () => undefined,
        docVars: () => ({}),
      };
  }
}

/** Collects every citation node's items, in document order. */
function collectCitations(node: PMNode, out: CiteItem[][] = []) {
  if (node.type === "citation") {
    out.push((node.attrs?.items as CiteItem[]) ?? []);
  }
  node.content?.forEach((child) => collectCitations(child, out));
  return out;
}

/**
 * Formats every citation and the bibliography, as the editor does.
 *
 * @param doc the document.
 * @param styleId the CSL style id.
 * @returns per-citation runs (null when a citation has no reference data),
 * and the bibliography.
 */
async function formatDocument(doc: PMNode, styleId: string) {
  const citations = collectCitations(doc);
  const items = new Map<string, CslItem>();
  const clusters: EngineCite[][] = [];
  const index: (number | null)[] = [];
  const canonical = canonicalRefIds(citations);
  for (const cites of citations) {
    const cluster = toEngineCites(cites, canonical, items);
    if (!cluster.length) {
      index.push(null);
      continue;
    }
    index.push(clusters.length);
    clusters.push(cluster);
  }
  let out: EngineOutput = {
    clusters: [],
    bibliography: [],
    hangingIndent: false,
  };
  if (clusters.length) {
    const [render, style] = await Promise.all([
      loadEngine(),
      loadStyle(styleId),
    ]);
    out = format(render, style, enUS, [...items.values()], clusters);
  }
  return {
    runs: index.map((i) => (i === null ? null : out.clusters[i])),
    bibliography: out.bibliography,
    hangingIndent: out.hangingIndent,
  };
}

/** Converts the document body to WordprocessingML. */
class BodyWriter {
  private rels: string[] = [];
  private nums: string[] = [];
  private citationIndex = 0;
  /** Embedded images, by part name under word/. */
  readonly media = new Map<string, Uint8Array>();

  constructor(
    private fields: FieldWriter,
    private formatted: Awaited<ReturnType<typeof formatDocument>>,
    private images: Map<string, LoadedImage>,
  ) {}

  /** Hyperlink relationships, for document.xml.rels. */
  get relationships() {
    return this.rels;
  }

  /** List instances, for numbering.xml. */
  get numbering() {
    return this.nums;
  }

  private link(href: string) {
    const id = `rIdLink${this.rels.length + 1}`;
    this.rels.push(
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${attr(href)}" TargetMode="External"/>`,
    );
    return id;
  }

  /** Inline content: text with marks, breaks, mentions, citations. */
  inline(nodes: PMNode[] = []): string {
    return nodes
      .map((node) => {
        switch (node.type) {
          case "text": {
            const marks = new Map(node.marks?.map((m) => [m.type, m]));
            const r = run(node.text ?? "", {
              bold: marks.has("strong"),
              italic: marks.has("em"),
              underline: marks.has("underline") || marks.has("link"),
              strike: marks.has("strikethrough"),
              code: marks.has("code_inline"),
              highlight: marks.has("highlight"),
              style: marks.has("link") ? "Hyperlink" : undefined,
            });
            const href = marks.get("link")?.attrs?.href;
            return typeof href === "string" && /^(https?|mailto):/.test(href)
              ? `<w:hyperlink r:id="${this.link(href)}">${r}</w:hyperlink>`
              : r;
          }
          case "br":
            return "<w:r><w:br/></w:r>";
          case "citation": {
            const items = (node.attrs?.items as CiteItem[]) ?? [];
            const runs = this.formatted.runs[this.citationIndex++];
            return runs
              ? this.fields.citation(
                  items.filter((i) => i.csl),
                  runs,
                )
              : run(`[${items.map((i) => `@${citeKey(i)}`).join("; ")}]`);
          }
          case "image":
            return this.image(node);
          case "mention":
            return run(String(node.attrs?.label ?? ""));
          case "emoji":
            return run(String(node.attrs?.["data-name"] ?? ""));
          case "math_inline":
            return run(this.text(node), { code: true });
          default:
            return run(this.text(node));
        }
      })
      .join("");
  }

  /** An image as an inline picture, or its label if it could not load. */
  private image(node: PMNode): string {
    const alt = String(node.attrs?.alt ?? "");
    const image = this.images.get(String(node.attrs?.src));
    if (!image) {
      return run(`[${alt || "image"}]`, { italic: true });
    }
    const n = this.media.size + 1;
    const name = `media/image${n}.${image.extension}`;
    this.media.set(name, image.data);
    const rid = `rIdImage${n}`;
    this.rels.push(
      `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${name}"/>`,
    );
    // The size shown in the editor if set, else the image's own, fit to the page.
    const w = Number(node.attrs?.width) || image.width;
    const h = Number(node.attrs?.height) || (image.height * w) / image.width;
    const scale = Math.min(1, MAX_WIDTH_EMU / (w * EMU_PER_PX));
    const cx = Math.round(w * EMU_PER_PX * scale);
    const cy = Math.round(h * EMU_PER_PX * scale);
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
      `<wp:docPr id="${n}" name="Picture ${n}" descr="${attr(alt)}"/>` +
      `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.${image.extension}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
      `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    );
  }

  private text(node: PMNode): string {
    return node.text ?? (node.content ?? []).map((n) => this.text(n)).join("");
  }

  private para(content: string, pPr = "") {
    return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${content}</w:p>`;
  }

  private newList(ordered: boolean, start = 1) {
    const id = this.nums.length + 1;
    this.nums.push(
      `<w:num w:numId="${id}"><w:abstractNumId w:val="${ordered ? 1 : 0}"/>` +
        (ordered
          ? `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride>`
          : "") +
        `</w:num>`,
    );
    return id;
  }

  /** Block content. */
  blocks(
    nodes: PMNode[] = [],
    ctx: { style?: string; list?: { num: number; level: number } } = {},
  ): string {
    return nodes.map((node) => this.block(node, ctx)).join("");
  }

  private block(
    node: PMNode,
    ctx: { style?: string; list?: { num: number; level: number } },
  ): string {
    const style = (name?: string) =>
      name ? `<w:pStyle w:val="${name}"/>` : "";
    switch (node.type) {
      case "paragraph": {
        const numPr = ctx.list
          ? `<w:numPr><w:ilvl w:val="${ctx.list.level}"/><w:numId w:val="${ctx.list.num}"/></w:numPr>`
          : "";
        return this.para(
          this.inline(node.content),
          style(ctx.list ? "ListParagraph" : ctx.style) + numPr,
        );
      }
      case "heading":
        return this.para(
          this.inline(node.content),
          style(`Heading${Math.min(Number(node.attrs?.level ?? 1), 6)}`),
        );
      case "blockquote":
      case "container_notice":
        return this.blocks(node.content, { ...ctx, style: "Quote" });
      case "container_toggle":
        return this.blocks(node.content, ctx);
      case "bullet_list":
      case "checkbox_list":
      case "ordered_list": {
        const level = ctx.list ? ctx.list.level + 1 : 0;
        const num =
          node.type === "ordered_list"
            ? this.newList(true, Number(node.attrs?.order ?? 1))
            : (ctx.list?.num ?? this.newList(false));
        return (node.content ?? [])
          .map((item) => {
            const [first, ...rest] = item.content ?? [];
            const box =
              item.type === "checkbox_item"
                ? run(item.attrs?.checked ? "☒ " : "☐ ")
                : "";
            const head =
              first?.type === "paragraph"
                ? this.para(
                    box + this.inline(first.content),
                    style("ListParagraph") +
                      `<w:numPr><w:ilvl w:val="${Math.min(level, 8)}"/><w:numId w:val="${num}"/></w:numPr>`,
                  )
                : this.block(first ?? { type: "paragraph" }, {
                    list: { num, level },
                  });
            return (
              head +
              this.blocks(rest, { list: { num, level: Math.min(level, 8) } })
            );
          })
          .join("");
      }
      case "code_block":
      case "code_fence":
      case "math_block":
        return this.text(node)
          .split("\n")
          .map((line) => this.para(run(line, { code: true }), style("Code")))
          .join("");
      case "hr":
        return this.para(
          "",
          `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>`,
        );
      case "table":
        return this.table(node);
      case "bibliography":
        return this.bibliography();
      case "video":
      case "attachment":
      case "embed": {
        const label = String(
          node.attrs?.alt || node.attrs?.title || node.attrs?.href || node.type,
        );
        return this.para(run(`[${label}]`, { italic: true }));
      }
      default:
        return node.content
          ? this.blocks(node.content, ctx)
          : this.para(run(this.text(node)));
    }
  }

  private table(node: PMNode) {
    const rows = (node.content ?? [])
      .map(
        (tr) =>
          `<w:tr>${(tr.content ?? [])
            .map(
              (cell) =>
                `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${
                  this.blocks(cell.content) || this.para("")
                }</w:tc>`,
            )
            .join("")}</w:tr>`,
      )
      .join("");
    const border = `w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"`;
    return (
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>` +
      ["top", "left", "bottom", "right", "insideH", "insideV"]
        .map((side) => `<w:${side} ${border}/>`)
        .join("") +
      `</w:tblBorders></w:tblPr>${rows}</w:tbl>` +
      this.para("")
    );
  }

  /** The bibliography; with fields, one field spans all its paragraphs. */
  private bibliography() {
    const entries: BibliographyEntry[] = this.formatted.bibliography;
    if (!entries.length) {
      return "";
    }
    const hanging =
      this.formatted.hangingIndent || entries.some((e) => e.first);
    const pPr =
      `<w:pStyle w:val="Bibliography"/>` +
      (hanging ? `<w:ind w:left="720" w:hanging="720"/>` : "");
    const field = this.fields.bibliography();
    const parts = field ? fieldParts(field.instr) : { begin: "", end: "" };
    return entries
      .map((entry, i) => {
        const label = entry.first
          ? engineRuns(entry.first) + "<w:r><w:tab/></w:r>"
          : "";
        return this.para(
          (i === 0 ? parts.begin : "") +
            label +
            engineRuns(entry.runs) +
            (i === entries.length - 1 ? parts.end : ""),
          pPr,
        );
      })
      .join("");
  }
}

const W_NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W_NS}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:rPr><w:sz w:val="48"/><w:b/></w:rPr></w:style>
${[1, 2, 3, 4, 5, 6]
  .map(
    (n) =>
      `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[36, 30, 26, 24, 22, 22][n - 1]}"/></w:rPr></w:style>`,
  )
  .join("\n")}
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Bibliography"><w:name w:val="Bibliography"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="auto"/></w:pPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`;

const levels = (ordered: boolean) =>
  Array.from({ length: 9 }, (_, i) => {
    const fmt = ordered
      ? ["decimal", "lowerLetter", "lowerRoman"][i % 3]
      : "bullet";
    const text = ordered ? `%${i + 1}.` : ["•", "◦", "▪"][i % 3];
    return `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`;
  }).join("");

/**
 * Builds a .docx of the document, with citations as Word fields that
 * Paperpile's or Zotero's add-in can refresh, or as plain formatted text.
 *
 * @param options what to export and how.
 * @returns the .docx file bytes.
 */
export async function buildDocx(input: Options): Promise<Uint8Array> {
  // Citation data can arrive from anywhere (API, collaboration, paste), so
  // every item is cleaned before any writer reads it.
  const clean = (node: PMNode): PMNode =>
    node.type === "citation"
      ? {
          ...node,
          attrs: { ...node.attrs, items: cleanCiteItems(node.attrs?.items) },
        }
      : node.content
        ? { ...node, content: node.content.map(clean) }
        : node;
  const options = { ...input, doc: clean(input.doc) };
  const formatted = await formatDocument(options.doc, options.styleId);
  const fields = fieldWriter(options);
  const loadImage = options.loadImage ?? fetchImage;
  const images = new Map<string, LoadedImage>();
  await Promise.all(
    [...imageSources(options.doc)].map(async (src) => {
      const image = await loadImage(src);
      if (image) {
        images.set(src, image);
      }
    }),
  );
  const writer = new BodyWriter(fields, formatted, images);
  const body =
    `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr>${run(options.title)}</w:p>` +
    writer.blocks(options.doc.content);

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  const docVars = Object.entries(fields.docVars())
    .map(([name, val]) => `<w:docVar w:name="${name}" w:val="${attr(val)}"/>`)
    .join("");
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings ${W_NS}><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>${
    docVars ? `<w:docVars>${docVars}</w:docVars>` : ""
  }</w:settings>`;

  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0">${levels(false)}</w:abstractNum><w:abstractNum w:abstractNumId="1">${levels(true)}</w:abstractNum>${writer.numbering.join("")}</w:numbering>`;

  const rel = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel("rIdStyles", "styles", "styles.xml")}${rel("rIdSettings", "settings", "settings.xml")}${rel("rIdNumbering", "numbering", "numbering.xml")}${writer.relationships.join("")}</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;

  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(options.title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().replace(/\.\d+Z$/, "Z")}</dcterms:created></cp:coreProperties>`;

  return zipSync({
    "[Content_Types].xml": strToU8(contentTypes),
    "_rels/.rels": strToU8(rootRels),
    "word/document.xml": strToU8(document),
    "word/_rels/document.xml.rels": strToU8(docRels),
    "word/styles.xml": strToU8(STYLES),
    "word/settings.xml": strToU8(settings),
    "word/numbering.xml": strToU8(numbering),
    "docProps/core.xml": strToU8(core),
    ...Object.fromEntries(
      [...writer.media].map(([name, data]) => [`word/${name}`, data]),
    ),
  });
}
