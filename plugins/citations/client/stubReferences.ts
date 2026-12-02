import type { CslItem } from "@shared/editor/lib/citations";

const nejm = { "container-title": "N Engl J Med", type: "article-journal" };
const author = (family: string, given: string) => ({ family, given });

/**
 * Published references for trying the citation UI before any provider is
 * connected. Replaced by Paperpile, Zotero and online search in M2.
 */
export const stubReferences: CslItem[] = [
  {
    ...nejm,
    id: "Leon2010",
    "citation-key": "Leon2010",
    title:
      "Transcatheter aortic-valve implantation for aortic stenosis in patients who cannot undergo surgery",
    author: [
      author("Leon", "Martin B."),
      author("Smith", "Craig R."),
      author("Mack", "Michael"),
    ],
    issued: { "date-parts": [[2010]] },
    volume: "363",
    issue: "17",
    page: "1597-1607",
    DOI: "10.1056/NEJMoa1008232",
  },
  {
    ...nejm,
    id: "Smith2011",
    "citation-key": "Smith2011",
    title:
      "Transcatheter versus surgical aortic-valve replacement in high-risk patients",
    author: [
      author("Smith", "Craig R."),
      author("Leon", "Martin B."),
      author("Mack", "Michael J."),
    ],
    issued: { "date-parts": [[2011]] },
    volume: "364",
    issue: "23",
    page: "2187-2198",
    DOI: "10.1056/NEJMoa1103510",
  },
  {
    ...nejm,
    id: "Leon2016",
    "citation-key": "Leon2016",
    title:
      "Transcatheter or surgical aortic-valve replacement in intermediate-risk patients",
    author: [
      author("Leon", "Martin B."),
      author("Smith", "Craig R."),
      author("Mack", "Michael J."),
    ],
    issued: { "date-parts": [[2016]] },
    volume: "374",
    issue: "17",
    page: "1609-1620",
    DOI: "10.1056/NEJMoa1514616",
  },
  {
    ...nejm,
    id: "Reardon2017",
    "citation-key": "Reardon2017",
    title:
      "Surgical or transcatheter aortic-valve replacement in intermediate-risk patients",
    author: [
      author("Reardon", "Michael J."),
      {
        family: "Mieghem",
        "non-dropping-particle": "Van",
        given: "Nicolas M.",
      },
      author("Popma", "Jeffrey J."),
    ],
    issued: { "date-parts": [[2017]] },
    volume: "376",
    issue: "14",
    page: "1321-1331",
    DOI: "10.1056/NEJMoa1700456",
  },
  {
    ...nejm,
    id: "Mack2019",
    "citation-key": "Mack2019",
    title:
      "Transcatheter aortic-valve replacement with a balloon-expandable valve in low-risk patients",
    author: [
      author("Mack", "Michael J."),
      author("Leon", "Martin B."),
      author("Thourani", "Vinod H."),
    ],
    issued: { "date-parts": [[2019]] },
    volume: "380",
    issue: "18",
    page: "1695-1705",
    DOI: "10.1056/NEJMoa1814052",
  },
  {
    ...nejm,
    id: "Popma2019",
    "citation-key": "Popma2019",
    title:
      "Transcatheter aortic-valve replacement with a self-expanding valve in low-risk patients",
    author: [
      author("Popma", "Jeffrey J."),
      author("Deeb", "G. Michael"),
      author("Yakubov", "Steven J."),
    ],
    issued: { "date-parts": [[2019]] },
    volume: "380",
    issue: "18",
    page: "1706-1715",
    DOI: "10.1056/NEJMoa1816885",
  },
];
