import type { JSONNode } from "../../test/editor";
import { findNodes, parser, schema, serializer } from "../../test/editor";
import { canonicalRefIds } from "../lib/citations";
import { citationMarkdown } from "../nodes/Citation";
import { parseCitationBody } from "./citations";

const parseToJSON = (markdown: string): JSONNode | undefined =>
  parser.parse(markdown)?.toJSON();

const roundTrip = (markdown: string) =>
  serializer.serialize(parser.parse(markdown)!).trim();

describe("citation markdown rules", () => {
  it("parses a cluster with a page locator", () => {
    const nodes = findNodes(
      parseToJSON("Shown before [@smith2020; @jones2021, p. 4]."),
      "citation"
    );
    expect(nodes).toHaveLength(1);
    expect(nodes[0].attrs?.items).toEqual([
      { refId: "smith2020" },
      { refId: "jones2021", label: "page", locator: "4" },
    ]);
  });

  it("round-trips citations and the bibliography marker", () => {
    const md = "Text [@a; @b, chap. 2] more.\n\n[bibliography]\n\nAfter.";
    expect(roundTrip(md)).toBe(md);
  });

  it("leaves links whose text starts with @ alone", () => {
    const doc = parseToJSON("[@user](https://example.com)");
    expect(findNodes(doc, "citation")).toHaveLength(0);
  });

  it("leaves mentions alone", () => {
    const doc = parseToJSON(
      "@[Ann](mention://8d7a5c2e-0a7b-4b8e-9f4a-2c1d3e4f5a6b/user/8d7a5c2e-0a7b-4b8e-9f4a-2c1d3e4f5a6b)"
    );
    expect(findNodes(doc, "citation")).toHaveLength(0);
  });

  it("leaves plain brackets alone", () => {
    expect(parseCitationBody("see @ below")).toBeUndefined();
    expect(parseCitationBody("@a; not a key")).toBeUndefined();
    expect(findNodes(parseToJSON("[note] and [@]"), "citation")).toHaveLength(
      0
    );
  });

  it("serializes the citekey from the CSL snapshot when present", () => {
    const doc = schema.nodes.doc.create(null, [
      schema.nodes.paragraph.create(null, [
        schema.nodes.citation.create({
          items: [
            {
              refId: "r1",
              csl: { id: "r1", "citation-key": "Edelman2020-nf" },
            },
          ],
        }),
      ]),
    ]);
    expect(serializer.serialize(doc).trim()).toBe("[@Edelman2020-nf]");
  });
});

describe("canonicalRefIds", () => {
  it("merges references that are the same paper by DOI or PMID", () => {
    const map = canonicalRefIds([
      [{ refId: "lib-1", csl: { id: "lib-1", DOI: "10.1056/NEJMoa1008232" } }],
      [
        {
          refId: "doi:10.1056/nejmoa1008232",
          csl: { id: "x", DOI: "10.1056/NEJMOA1008232", PMID: "20961243" },
        },
        { refId: "pmid:20961243", csl: { id: "y", PMID: "20961243" } },
        { refId: "other", csl: { id: "other" } },
      ],
    ]);
    expect(map.get("doi:10.1056/nejmoa1008232")).toBe("lib-1");
    expect(map.get("pmid:20961243")).toBe("lib-1");
    expect(map.get("other")).toBe("other");
  });
});

describe("citationMarkdown", () => {
  it("cannot be made to end early and start a link by a crafted id", () => {
    const markdown = citationMarkdown([
      { refId: "a](javascript:alert(1))[b" },
      { refId: "x; @y" },
    ]);
    expect(markdown).toBe("[@a__javascript:alert_1___b; @x___y]");
    const nodes = findNodes(parseToJSON(`See ${markdown}.`), "citation");
    expect(nodes).toHaveLength(1);
    expect(findNodes(parseToJSON(`See ${markdown}.`), "link")).toHaveLength(0);
  });
});
