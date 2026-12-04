// @vitest-isolate true
import { strFromU8, unzipSync, unzlibSync } from "fflate";
import type { CiteItem } from "@shared/editor/lib/citations";
import {
  buildDocx,
  CitationFieldMode,
  paperpileStyle,
  toPaperpileItem,
} from "./docx";
import type * as Engine from "./engine";

vi.mock("./loadStyle", () => ({ loadStyle: async () => "<style/>" }));
vi.mock("./engine", async (importOriginal) => ({
  ...(await importOriginal<typeof Engine>()),
  loadEngine: async () => () => "",
  // One superscript number per cluster, and one bibliography entry per item.
  format: (
    _render: unknown,
    _style: string,
    _locale: string,
    items: { id: string; title: string }[],
    clusters: unknown[],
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
    }),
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
    unescape(m[1]),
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
      /^ADDIN paperpile_citation <clusterId>([A-Z]\d{3}){4}<\/clusterId><metadata>(<citation><id>[0-9a-f-]{36}<\/id><\/citation>){2}<\/metadata><data>[A-Za-z0-9+/=]+<\/data> \\\* MERGEFORMAT$/,
    );
    expect(second).toContain("<metadata><citation>");
    expect(bib).toMatch(/^ADDIN paperpile_bibliography <pp-bibliography>/);
    const blob = first.match(/<data>(.*)<\/data>/)![1];
    const items = JSON.parse(
      strFromU8(
        unzlibSync(Uint8Array.from(atob(blob), (c) => c.charCodeAt(0))),
      ),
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
      'w:name="paperpile-styleFile" w:val="american-medical-association.csl"',
    );
  });

  it("writes Zotero fields with embedded CSL items and the style preference", async () => {
    const { read } = await build(CitationFieldMode.Zotero);
    const [first, second, bib] = instructions(read("word/document.xml"));
    const json = JSON.parse(
      first.replace(/^ADDIN ZOTERO_ITEM CSL_CITATION /, ""),
    );
    expect(json.citationItems.map((c: { id: number }) => c.id)).toEqual([1, 2]);
    expect(json.citationItems[1]).toMatchObject({
      locator: "12",
      label: "page",
    });
    expect(json.citationItems[0].itemData.title).toBe(leon.csl!.title);
    expect(json.citationItems[0].uris).toEqual([]);
    // The same reference keeps its number in a later citation.
    expect(
      JSON.parse(second.replace(/^ADDIN ZOTERO_ITEM CSL_CITATION /, ""))
        .citationItems[0].id,
    ).toBe(2);
    expect(bib).toMatch(/^ADDIN ZOTERO_BIBL .* CSL_BIBLIOGRAPHY$/);
    expect(unescape(read("word/settings.xml"))).toContain(
      'style id="http://www.zotero.org/styles/american-medical-association"',
    );
  });

  it("links references cited from Zotero to their library item", async () => {
    const zotero: CiteItem = {
      ...leon,
      refId: "12345/ABCD2345",
      source: "zotero",
    };
    const files = unzipSync(
      await buildDocx({
        title: "t",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "citation", attrs: { items: [zotero] } }],
            },
          ],
        },
        styleId: "american-medical-association",
        styleTitle: "AMA",
        mode: CitationFieldMode.Zotero,
      }),
    );
    const [code] = instructions(strFromU8(files["word/document.xml"]));
    expect(
      JSON.parse(code.replace(/^ADDIN ZOTERO_ITEM CSL_CITATION /, ""))
        .citationItems[0].uris,
    ).toEqual(["http://zotero.org/users/12345/items/ABCD2345"]);
  });

  it("lists a paper cited from two sources once", async () => {
    const online: CiteItem = {
      refId: "doi:10.1056/nejmoa1008232",
      source: "online",
      csl: { ...leon.csl!, id: "doi:10.1056/nejmoa1008232" },
    };
    const files = unzipSync(
      await buildDocx({
        title: "t",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "citation", attrs: { items: [leon] } },
                { type: "citation", attrs: { items: [online, mack] } },
              ],
            },
            { type: "bibliography" },
          ],
        },
        styleId: "american-medical-association",
        styleTitle: "AMA",
        mode: CitationFieldMode.Plain,
      }),
    );
    const xml = strFromU8(files["word/document.xml"]);
    expect(xml.match(/w:val="Bibliography"/g)).toHaveLength(2);
  });

  it("maps CSL people to the add-in's author fields", () => {
    expect(
      toPaperpileItem({
        refId: "x",
        csl: {
          id: "x",
          author: [{ family: "Van Mieghem", given: "Nicolas M" }],
        },
      }).author,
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

describe("paperpileStyle", () => {
  it("uses Paperpile's ids for curated styles and CSL ids otherwise", () => {
    expect(paperpileStyle("apa")["paperpile-styleId"]).toBe("pp-apa7");
    expect(paperpileStyle("american-medical-association")).toEqual({
      "paperpile-styleId": "american-medical-association",
      "paperpile-styleFile": "american-medical-association.csl",
    });
  });
  it("writes EndNote fields with full records, keeping EndNote's own ids", async () => {
    const fromEndNote: CiteItem = {
      ...mack,
      refId: "endnote-abc123-476",
      csl: { ...mack.csl!, id: "endnote-abc123-476" },
    };
    const files = unzipSync(
      await buildDocx({
        title: "EndNote",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "citation", attrs: { items: [leon, fromEndNote] } },
              ],
            },
            { type: "bibliography" },
          ],
        },
        styleId: "american-medical-association",
        styleTitle: "AMA",
        mode: CitationFieldMode.EndNote,
      }),
    );
    const [cite, list] = instructions(strFromU8(files["word/document.xml"]));
    expect(list).toBe("ADDIN EN.REFLIST");
    expect(cite).toMatch(
      /^ADDIN EN\.CITE <EndNote><Cite>.*<\/Cite><\/EndNote>$/,
    );
    const [first, second] = cite.match(/<Cite>.*?<\/Cite>/g)!;
    expect(first).toContain(
      "<Author>Leon</Author><Year>2010</Year><RecNum>1</RecNum>",
    );
    expect(first).toContain("<DisplayText>1</DisplayText>");
    expect(first).toContain('<ref-type name="Journal Article">17</ref-type>');
    expect(first).toContain("<author>Leon, Martin B</author>");
    expect(first).toContain(
      "<full-title>New England Journal of Medicine</full-title>",
    );
    expect(first).toContain(
      "<electronic-resource-num>10.1056/NEJMoa1008232</electronic-resource-num>",
    );
    expect(second).toContain('<key app="EN" db-id="abc123">476</key>');
    expect(second).toContain("<RecNum>476</RecNum><Pages>12</Pages>");
  });

  it("exports malformed citation data in every mode without failing", async () => {
    for (const mode of Object.values(CitationFieldMode)) {
      const bytes = await buildDocx({
        title: "Malformed",
        doc: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                {
                  type: "citation",
                  attrs: {
                    items: [
                      {
                        refId: "a",
                        csl: { author: "Smith", issued: "2020", title: 42 },
                      },
                      { refId: 7 },
                      null,
                    ],
                  },
                },
              ],
            },
            { type: "bibliography" },
          ],
        },
        styleId: "american-medical-association",
        styleTitle: "AMA",
        mode,
      });
      expect(strFromU8(unzipSync(bytes)["word/document.xml"])).toContain(
        "<w:body>",
      );
    }
  });

  it("embeds images, fit to the page, and labels one that cannot load", async () => {
    const image = (src: string, attrs = {}) => ({
      type: "image",
      attrs: { src, alt: `Figure ${src}`, ...attrs },
    });
    const bytes = await buildDocx({
      title: "Images",
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [image("a"), image("b", { width: 100, height: 50 })],
          },
          { type: "paragraph", content: [image("missing")] },
        ],
      },
      styleId: "american-medical-association",
      styleTitle: "AMA",
      mode: CitationFieldMode.Plain,
      loadImage: async (src) =>
        src === "missing"
          ? undefined
          : {
              data: new Uint8Array([1, 2, 3]),
              extension: "png",
              width: 2000,
              height: 1000,
            },
    });
    const files = unzipSync(bytes);
    expect(files["word/media/image1.png"]).toEqual(new Uint8Array([1, 2, 3]));
    expect(files["word/media/image2.png"]).toBeDefined();
    const xml = strFromU8(files["word/document.xml"]);
    // 2000 px is wider than the page: 6.5 inches, half as tall.
    expect(xml).toContain('<wp:extent cx="5943600" cy="2971800"/>');
    // The editor's size: 100 × 50 px.
    expect(xml).toContain('<wp:extent cx="952500" cy="476250"/>');
    expect(xml).toContain("[Figure missing]");
    expect(strFromU8(files["word/_rels/document.xml.rels"])).toContain(
      'Target="media/image1.png"',
    );
    expect(strFromU8(files["[Content_Types].xml"])).toContain(
      'Extension="png"',
    );
  });
});
