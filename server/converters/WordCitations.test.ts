import { deflateSync } from "node:zlib";
import {
  extractWordCitationParts,
  extractWordCitations,
  insertWordCitations,
} from "./WordCitations";

/** A complex field as Word writes it: begin, code runs, separate, text, end. */
const field = (code: string, display: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
  `<w:r><w:instrText xml:space="preserve">${code}</w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>` +
  `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>${display}</w:t></w:r>` +
  `<w:r><w:fldChar w:fldCharType="end"/></w:r>`;

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const paperpile = (items: object[]) =>
  escape(
    `ADDIN paperpile_citation <clusterId>A1</clusterId><metadata><citation><id>X</id></citation></metadata>` +
      `<data>${deflateSync(JSON.stringify(items)).toString("base64")}</data> \\* MERGEFORMAT`
  );

const paragraph = (runs: string) => `<w:p><w:pPr/>${runs}</w:p>`;
const text = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;

describe("extractWordCitations", () => {
  it("reads a Paperpile citation, linked to the library by source_id", () => {
    const xml = paragraph(
      text("Tumors are rare") +
        field(
          paperpile([
            {
              _id: "ABC",
              source_id: "00000000-0000-0000-0000-000000000001",
              citekey: "Leon2010-ab",
              pubtype: "PP_ARTICLE",
              title:
                "Transcatheter Aortic-Valve Implantation for Aortic Stenosis",
              journal: "N. Engl. J. Med.",
              journalfull: "The New England journal of medicine",
              volume: "363",
              pages: "1597-1607",
              doi: "10.1056/NEJMoa1008232",
              published: { year: "2010", month: "10" },
              author: [{ first: "Martin B", last: "Leon" }],
            },
          ]),
          "1"
        ) +
        text(".")
    );
    const { xml: out, citations } = extractWordCitations(xml);
    expect(out).not.toContain("fldChar");
    expect(out).toContain("Tumors are rare");
    expect([...citations.values()]).toEqual([
      [
        {
          refId: "00000000-0000-0000-0000-000000000001",
          source: "paperpile",
          csl: expect.objectContaining({
            id: "00000000-0000-0000-0000-000000000001",
            type: "article-journal",
            "citation-key": "Leon2010-ab",
            author: [{ family: "Leon", given: "Martin B" }],
            "container-title": "The New England journal of medicine",
            issued: { "date-parts": [[2010, 10]] },
            DOI: "10.1056/NEJMoa1008232",
          }),
        },
      ],
    ]);
  });

  it("reads a Zotero citation with its locator and library link", () => {
    const json = {
      citationID: "abc",
      citationItems: [
        {
          id: 1,
          uris: ["http://zotero.org/users/42/items/ABCD2345"],
          itemData: {
            id: 1,
            type: "article-journal",
            title: "A synthetic paper",
          },
          locator: "12",
          label: "page",
        },
      ],
    };
    const { citations } = extractWordCitations(
      paragraph(
        field(
          escape(`ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify(json)}`),
          "1"
        )
      )
    );
    expect([...citations.values()]).toEqual([
      [
        {
          refId: "42/ABCD2345",
          source: "zotero",
          csl: {
            id: "42/ABCD2345",
            type: "article-journal",
            title: "A synthetic paper",
          },
          locator: "12",
          label: "page",
        },
      ],
    ]);
  });

  it("replaces the add-in's reference list with one bibliography", () => {
    const xml =
      paragraph(text("References")) +
      `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>ADDIN paperpile_bibliography &lt;pp-bibliography&gt;x&lt;/pp-bibliography&gt;</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${text("1. First entry")}</w:p>` +
      paragraph(
        text("2. Second entry") + `<w:r><w:fldChar w:fldCharType="end"/></w:r>`
      ) +
      paragraph(text("Figures"));
    const { xml: out } = extractWordCitations(xml);
    expect(out).not.toContain("entry");
    expect(out).toContain("References");
    expect(out).toContain("Figures");
    expect(out.match(/OUTLINECITATIONBIBLIOGRAPHY/g)).toHaveLength(1);
  });

  it("leaves other fields, and unreadable citations, as they are", () => {
    const xml = paragraph(
      field("PAGE", "3") +
        field(
          "ADDIN paperpile_citation &lt;data&gt;not base64&lt;/data&gt;",
          "(Doe 2020)"
        )
    );
    const { xml: out, citations } = extractWordCitations(xml);
    expect(out).toBe(xml);
    expect(citations.size).toBe(0);
  });
});

describe("insertWordCitations", () => {
  it("turns placeholders into citation and bibliography elements", () => {
    const items = [
      { refId: "a", csl: { id: "a", title: `Quotes "and" <tags>` } },
    ];
    const html = insertWordCitations(
      "<p>Rare OUTLINECITATION0X.</p><p>OUTLINECITATIONBIBLIOGRAPHY</p>",
      new Map([["OUTLINECITATION0X", items]])
    );
    const span = html.match(
      /<span class="citation" id="[^"]+" data-items="([^"]*)"><\/span>/
    );
    expect(span).not.toBeNull();
    expect(
      JSON.parse(
        span![1]
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&amp;/g, "&")
      )
    ).toEqual(items);
    expect(html).toContain('<div class="bibliography"></div>');
  });
  it("joins citations side by side into one, each reference once", () => {
    const item = (refId: string) => ({ refId, csl: { id: refId } });
    const html = insertWordCitations(
      "<p>Rare OUTLINECITATION0X OUTLINECITATION1XOUTLINECITATION2X, and OUTLINECITATION3X.</p>",
      new Map([
        ["OUTLINECITATION0X", [item("a")]],
        ["OUTLINECITATION1X", [item("b"), item("a")]],
        ["OUTLINECITATION2X", [item("c")]],
        ["OUTLINECITATION3X", [item("d")]],
      ])
    );
    const clusters = [...html.matchAll(/data-items="([^"]*)"/g)].map((m) =>
      (JSON.parse(m[1].replace(/&quot;/g, '"')) as { refId: string }[]).map(
        (i) => i.refId
      )
    );
    expect(clusters).toEqual([["a", "b", "c"], ["d"]]);
  });
});

describe("extractWordCitationParts", () => {
  const zotero = escape(
    `ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify({
      citationItems: [
        {
          uris: ["http://zotero.org/users/42/items/ABCD2345"],
          itemData: { id: 1, title: "A synthetic paper" },
        },
      ],
    })}`
  );
  const mark = (id: number) =>
    `<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`;
  const note = (id: number, runs: string) =>
    `<w:footnote w:id="${id}"><w:p><w:r><w:footnoteRef/></w:r>${text(" ")}${runs}</w:p></w:footnote>`;

  it("puts a note that is only a citation (a note style) where its mark was", () => {
    const parts = extractWordCitationParts({
      document: paragraph(text("Closure") + mark(1) + text(" works.")),
      footnotes: `<w:footnotes>${note(1, field(zotero, "Doshi et al."))}</w:footnotes>`,
    });
    expect(parts.citations.size).toBe(1);
    const [key] = [...parts.citations.keys()];
    expect(parts.document).toContain(key);
    expect(parts.document).not.toContain("footnoteReference");
    expect(parts.footnotes).not.toContain('w:id="1"');
  });

  it("keeps a note with its own text, with its citation made live", () => {
    const parts = extractWordCitationParts({
      document: paragraph(text("Closure") + mark(2)),
      footnotes: `<w:footnotes>${note(2, text("See also ") + field(zotero, "Doshi et al."))}</w:footnotes>`,
    });
    const [key] = [...parts.citations.keys()];
    expect(parts.document).toContain("footnoteReference");
    expect(parts.footnotes).toContain("See also");
    expect(parts.footnotes).toContain(key);
  });
});
