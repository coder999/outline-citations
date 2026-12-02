import { crossrefToCsl, pubmedToCsl } from "./online";

// Shapes of real Crossref and PubMed records for a published trial.
describe("online search mapping", () => {
  it("maps a Crossref work", () => {
    expect(
      crossrefToCsl({
        DOI: "10.1056/NEJMoa1008232",
        type: "journal-article",
        title: [
          "Transcatheter Aortic-Valve Implantation for Aortic Stenosis in Patients Who Cannot Undergo Surgery",
        ],
        author: [{ given: "Martin B.", family: "Leon" }],
        "container-title": ["New England Journal of Medicine"],
        "short-container-title": ["N Engl J Med"],
        issued: { "date-parts": [[2010, 10, 21]] },
        volume: "363",
        issue: "17",
        page: "1597-1607",
        publisher: "Massachusetts Medical Society",
      }),
    ).toEqual({
      id: "doi:10.1056/nejmoa1008232",
      type: "article-journal",
      title:
        "Transcatheter Aortic-Valve Implantation for Aortic Stenosis in Patients Who Cannot Undergo Surgery",
      author: [{ family: "Leon", given: "Martin B." }],
      "container-title": "New England Journal of Medicine",
      "container-title-short": "N Engl J Med",
      issued: { "date-parts": [[2010, 10, 21]] },
      volume: "363",
      issue: "17",
      page: "1597-1607",
      DOI: "10.1056/NEJMoa1008232",
    });
  });

  it("maps a PubMed summary, splitting initials and the date", () => {
    const item = pubmedToCsl({
      uid: "20961243",
      title:
        "Transcatheter aortic-valve implantation for aortic stenosis in patients who cannot undergo surgery.",
      authors: [
        { name: "Leon MB", authtype: "Author" },
        { name: "PARTNER Trial Investigators", authtype: "CollectiveName" },
      ],
      fulljournalname: "The New England journal of medicine",
      source: "N Engl J Med",
      pubdate: "2010 Oct 21",
      volume: "363",
      issue: "17",
      pages: "1597-607",
      articleids: [{ idtype: "doi", value: "10.1056/NEJMoa1008232" }],
    });
    expect(item).toMatchObject({
      id: "pmid:20961243",
      title:
        "Transcatheter aortic-valve implantation for aortic stenosis in patients who cannot undergo surgery",
      author: [{ family: "Leon", given: "M B" }],
      issued: { "date-parts": [[2010, 10, 21]] },
      DOI: "10.1056/NEJMoa1008232",
      PMID: "20961243",
    });
  });

  it("keeps a year-only PubMed date", () => {
    expect(pubmedToCsl({ uid: "1", pubdate: "2019" }).issued).toEqual({
      "date-parts": [[2019]],
    });
  });
});
