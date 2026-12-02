import { paperpileToCsl } from "./toCsl";

describe("paperpileToCsl", () => {
  it("maps a journal article", () => {
    const csl = paperpileToCsl({
      id: "00000000-0000-0000-0000-000000000001",
      type: "article",
      title: "A synthetic trial",
      citekey: "Doe2020-ab",
      published: "2020-11",
      journal: "J. Synth. Med.",
      volume: "9",
      issue: "6",
      pages: "508-509",
      doi: "10.0000/synthetic",
      url: "http://dx.doi.org/10.0000/synthetic\nhttps://example.com/other",
      author: [
        { kind: "person", given: "Jane Q", family: "Doe" },
        { kind: "group", name: "Synthetic Trial Investigators" },
      ],
    });
    expect(csl).toEqual({
      id: "00000000-0000-0000-0000-000000000001",
      type: "article-journal",
      title: "A synthetic trial",
      "citation-key": "Doe2020-ab",
      author: [
        { family: "Doe", given: "Jane Q" },
        { literal: "Synthetic Trial Investigators" },
      ],
      "container-title": "J. Synth. Med.",
      "container-title-short": "J. Synth. Med.",
      volume: "9",
      issue: "6",
      page: "508-509",
      DOI: "10.0000/synthetic",
      URL: "http://dx.doi.org/10.0000/synthetic",
      issued: { "date-parts": [[2020, 11]] },
    });
  });

  it("falls back to a journal article for unknown types", () => {
    expect(paperpileToCsl({ id: "x", type: "mystery" }).type).toBe(
      "article-journal",
    );
  });
});
