import { cslToZotero } from "./toZotero";

describe("cslToZotero", () => {
  it("maps an online search result to a Zotero journal article", () => {
    expect(
      cslToZotero({
        id: "doi:10.1056/nejmoa1008232",
        type: "article-journal",
        title: "Transcatheter Aortic-Valve Implantation for Aortic Stenosis",
        author: [
          { family: "Leon", given: "Martin B." },
          { literal: "PARTNER Trial Investigators" },
        ],
        "container-title": "New England Journal of Medicine",
        "container-title-short": "N Engl J Med",
        issued: { "date-parts": [[2010, 10, 21]] },
        volume: "363",
        issue: "17",
        page: "1597-1607",
        DOI: "10.1056/NEJMoa1008232",
        PMID: "20961243",
      }),
    ).toMatchObject({
      itemType: "journalArticle",
      title: "Transcatheter Aortic-Valve Implantation for Aortic Stenosis",
      creators: [
        { creatorType: "author", lastName: "Leon", firstName: "Martin B." },
        { creatorType: "author", name: "PARTNER Trial Investigators" },
      ],
      publicationTitle: "New England Journal of Medicine",
      journalAbbreviation: "N Engl J Med",
      date: "2010-10-21",
      volume: "363",
      issue: "17",
      pages: "1597-1607",
      DOI: "10.1056/NEJMoa1008232",
      extra: "PMID: 20961243",
    });
  });

  it("leaves missing fields empty", () => {
    expect(cslToZotero({ id: "x", title: "T" })).toMatchObject({
      date: "",
      DOI: "",
      extra: "",
      creators: [],
    });
  });
});
