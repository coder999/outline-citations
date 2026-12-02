/** A CSL style offered in the style menu. */
export type CitationStyleOption = {
  /** The CSL style id, as in https://www.zotero.org/styles/<id>. */
  id: string;
  /** The display name. */
  title: string;
  /** The independent style file that formats it (dependent styles share one). */
  file: string;
};

/** The style used when neither the document nor the team chooses one. */
export const DEFAULT_CITATION_STYLE = "american-medical-association";

/** Styles bundled with the citations plugin, in menu order. */
export const citationStyles: CitationStyleOption[] = [
  {
    id: "american-medical-association",
    title: "AMA",
    file: "american-medical-association",
  },
  { id: "jama", title: "JAMA", file: "american-medical-association" },
  {
    id: "the-new-england-journal-of-medicine",
    title: "NEJM",
    file: "the-new-england-journal-of-medicine",
  },
  {
    id: "journal-of-the-american-college-of-cardiology",
    title: "JACC",
    file: "journal-of-the-american-college-of-cardiology",
  },
  { id: "circulation", title: "Circulation", file: "stroke" },
  {
    id: "nlm-citation-sequence",
    title: "Vancouver (NLM)",
    file: "nlm-citation-sequence",
  },
  { id: "apa", title: "APA 7th", file: "apa" },
  {
    id: "chicago-author-date",
    title: "Chicago (author-date)",
    file: "chicago-author-date",
  },
  {
    id: "harvard-cite-them-right",
    title: "Harvard",
    file: "harvard-cite-them-right",
  },
  { id: "ieee", title: "IEEE", file: "ieee" },
  { id: "nature", title: "Nature", file: "nature" },
];
