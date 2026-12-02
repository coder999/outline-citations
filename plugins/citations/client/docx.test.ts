// @vitest-isolate true
import { strFromU8, unzipSync, unzlibSync } from "fflate";
import type { CiteItem } from "@shared/editor/lib/citations";
import { buildDocx, CitationFieldMode, toPaperpileItem } from "./docx";

vi.mock("./loadStyle", () => ({ loadStyle: async () => "<style/>" }));
vi.mock("./engine", () => ({
  loadEngine: async () => () => "",
  // One superscript number per cluster, and one bibliography entry per item.
  format: (
    _render: unknown,
    _style: string,
    _locale: string,
    items: { id: string; title: string }[],
    clusters: unknown[]
  ) => ({
    clusters: clusters.map((_c, i) => [{ text: String(i + 1), sup: true }]),
    bibliography: items.map((item, i) => ({
      id: item.id,
      first: [{ text: `${i + 1}.` }],
      runs: [{ text: item.title }, { text: " N Engl J Med.", italic: true }],
    })),
    hangingIndent: false,
  }),
}));

// Published trials (synthetic snapshots; no library data).
const leon: CiteItem = {
  refId: "pp-1",
  source: "paperpile",
  csl: {
    id: "pp-1",
    type: "article-journal",
    title: "Transcatheter aortic-valve implantation for aortic stenosis",
    "citation-key": "Leon2010",
    author: [{ family: "Leon", given: "Martin B" }],
    "container-title": "New England Journal of Medicine",
    "container-title-short": "N Engl J Med",
    issued: { "date-parts": [[2010, 10, 21]] },
    DOI: "10.1056/NEJMoa1008232",
  },
};
const mack: CiteItem = {
  refId: "pp-2",
  locator: "12",
  label: "page",
  csl: {
    id: "pp-2",
    type: "article-journal",
    title:
      "Transcatheter aortic-valve replacement with a balloon-expandable valve in low-risk patients",
    author: [{ family: "Mack", given: "Michael J" }],
    issued: { "date-parts": [[2019]] },
  },
};

const doc = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [{ type: "text", text: "Background" }],
    },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "TAVR is effective " },
        { type: "citation", attrs: { items: [leon, mack] } },
        { type: "text", text: " and " },
        { type: "text", text: "safe", marks: [{ type: "em" }] },
        { type: "citation", attrs: { items: [mack] } },
      ],
    },
    {
      type: "bullet_list",
      content: [
        {
          type: "list_item",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "item" }] },
          ],
        },
      ],
    },
    { type: "bibliography" },
  ],
};

const build = async (mode: CitationFieldMode) => {
  const files = unzipSync(
    await buildDocx({
      title: "Test & <doc>",
      doc,
      styleId: "american-medical-association",
      styleTitle: "AMA",
      mode,
    })
  );
  const read = (name: string) => strFromU8(files[name]);
  return { files, read };
};

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

const instructions = (xml: string) =>
  [...xml.matchAll(/<w:instrText[^>]*>([^<]*)<\/w:instrText>/g)].map((m) =>
    unescape(m[1])
  );

describe("buildDocx", () => {
  it("writes the package parts", async () => {
    const { files, read } = await build(CitationFieldMode.Plain);
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "word/_rels/document.xml.rels",
      "word/document.xml",
      "word/numbering.xml",
      "word/settings.xml",
      "word/styles.xml",
    ]);
    const xml = read("word/document.xml");
    expect(xml).toContain("Test &amp; &lt;doc&gt;");
    expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
    expect(xml).toContain('<w:numId w:val="1"/>');
    expect(xml).not.toContain("fldChar");
  });

  it("writes Paperpile fields with add-in items built from scratch", async () => {
    const { read } = await build(CitationFieldMode.Paperpile);
    const xml = read("word/document.xml");
    const [first, second, bib] = instructions(xml);
    expect(first).toMatch(
      /^ADDIN paperpile_citation <clusterId>([A-Z]\d{3}){4}<\/clusterId><metadata>(<citation><id>[0-9a-f-]{36}<\/id><\/citation>){2}<\/metadata><data>[A-Za-z0-9+/=]+<\/data> \\\* MERGEFORMAT$/
    );
    expect(second).toContain("<metadata><citation>");
    expect(bib).toMatch(/^ADDIN paperpile_bibliography <pp-bibliography>/);
    const blob = first.match(/<data>(.*)<\/data>/)![1];
    const items = JSON.parse(
      strFromU8(unzlibSync(Uint8Array.from(atob(blob), (c) => c.charCodeAt(0))))
    );
    expect(items[0]).toMatchObject({
      source_id: "pp-1",
      citekey: "Leon2010",
      pubtype: "PP_ARTICLE",
      journal: "N Engl J Med",
      journalfull: "New England Journal of Medicine",
      published: { year: "2010", month: "10", day: "21" },
      author: [
        {
          first: "Martin B",
          last: "Leon",
          initials: "MB",
          formatted: "Leon MB",
        },
      ],
    });
    // A reference not from Paperpile carries no library id.
    expect(items[1].source_id).toBeUndefined();
    expect(JSON.stringify(items)).not.toMatch(/ownerEmail|_citeMd5/);
    // The bibliography field spans its entry paragraphs.
    const bibXml = xml.slice(xml.indexOf("paperpile_bibliography"));
    expect(bibXml.match(/fldCharType="end"/g)).toHaveLength(1);
    expect(read("word/settings.xml")).toContain(
      'w:name="paperpile-styleFile" w:val="american-medical-association.csl"'
    );
  });

  it("writes Zotero fields with embedded CSL items and the style preference", async () => {
    const { read } = await build(CitationFieldMode.Zotero);
    const [first, second, bib] = instructions(read("word/document.xml"));
    const json = JSON.parse(
      first.replace(/^ADDIN ZOTERO_ITEM CSL_CITATION /, "")
    );
    expect(json.citationItems.map((c: { id: number }) => c.id)).toEqual([1, 2]);
    expect(json.citationItems[1]).toMatchObject({
      locator: "12",
      label: "page",
    });
    expect(json.citationItems[0].itemData.title).toBe(leon.csl!.title);
    // The same reference keeps its number in a later citation.
    expect(
      JSON.parse(second.replace(/^ADDIN ZOTERO_ITEM CSL_CITATION /, ""))
        .citationItems[0].id
    ).toBe(2);
    expect(bib).toMatch(/^ADDIN ZOTERO_BIBL .* CSL_BIBLIOGRAPHY$/);
    expect(unescape(read("word/settings.xml"))).toContain(
      'style id="http://www.zotero.org/styles/american-medical-association"'
    );
  });

  it("maps CSL people to the add-in's author fields", () => {
    expect(
      toPaperpileItem({
        refId: "x",
        csl: {
          id: "x",
          author: [{ family: "Van Mieghem", given: "Nicolas M" }],
        },
      }).author
    ).toEqual([
      {
        first: "Nicolas M",
        last: "Van Mieghem",
        initials: "NM",
        formatted: "Van Mieghem NM",
      },
    ]);
  });
});
