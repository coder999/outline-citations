import { delay, http, HttpResponse } from "msw";
import { DocumentPreference } from "@shared/types";
import Redis from "@server/storage/redis";
import { buildDocument, buildShare, buildUser } from "@server/test/factories";
import { server as msw } from "@server/test/msw";
import { getTestServer } from "@server/test/support";

const server = getTestServer();
const CROSSREF = "https://api.crossref.org/works";
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

const work = (doi: string, title: string) => ({
  DOI: doi,
  type: "journal-article",
  title: [title],
  author: [{ given: "Jane", family: "Doe" }],
  "container-title": ["Synthetic Journal"],
  issued: { "date-parts": [[2020]] },
});

const summary = (uid: string, title: string, doi?: string) => ({
  uid,
  title,
  authors: [{ name: "Doe J", authtype: "Author" }],
  fulljournalname: "Synthetic Journal",
  pubdate: "2020",
  articleids: doi ? [{ idtype: "doi", value: doi }] : [],
});

/** PubMed finds papers 1 and 2; Crossref finds 1 (same DOI) and 3. */
function mockSources({ crossrefDown = false } = {}) {
  msw.use(
    // Paper three is not in PubMed.
    http.get(`${EUTILS}/esearch.fcgi`, ({ request }) =>
      HttpResponse.json({
        esearchresult: {
          idlist: new URL(request.url).searchParams
            .get("term")
            ?.includes("10.1000/three")
            ? []
            : ["101", "102"],
        },
      }),
    ),
    http.get(`${EUTILS}/esummary.fcgi`, () =>
      HttpResponse.json({
        result: {
          uids: ["101", "102"],
          "101": summary("101", "Paper one.", "10.1000/ONE"),
          "102": summary("102", "Paper two."),
        },
      }),
    ),
    http.get(CROSSREF, () =>
      crossrefDown
        ? new HttpResponse(null, { status: 500 })
        : HttpResponse.json({
            message: {
              items: [
                work("10.1000/one", "Paper One"),
                work("10.1000/three", "Paper Three"),
              ],
            },
          }),
    ),
    http.get(`${CROSSREF}/:doi`, ({ params }) =>
      params.doi === "10.1000/three"
        ? HttpResponse.json({ message: work("10.1000/three", "Paper Three") })
        : new HttpResponse(null, { status: 404 }),
    ),
  );
}

describe("#citations.online", () => {
  it("lists a paper found by both sources once, with its PMID", async () => {
    mockSources();
    const user = await buildUser();
    const res = await server.post("/api/citations.online", user, {
      body: { query: "synthetic" },
    });
    const { data } = await res.json();
    expect(res.status).toEqual(200);
    expect(
      data.map((i: { id: string; PMID?: string }) => [i.id, i.PMID]),
    ).toEqual([
      ["doi:10.1000/one", "101"],
      ["pmid:102", "102"],
      ["doi:10.1000/three", undefined],
    ]);
  });

  it("still answers when one source is down", async () => {
    mockSources({ crossrefDown: true });
    const user = await buildUser();
    const res = await server.post("/api/citations.online", user, {
      body: { query: "synthetic" },
    });
    const { data } = await res.json();
    expect(data.map((i: { id: string }) => i.id)).toEqual([
      "pmid:101",
      "pmid:102",
    ]);
  });

  it("answers when one source sends nonsense and the other hangs", async () => {
    msw.use(
      http.get(`${EUTILS}/esearch.fcgi`, () => HttpResponse.text("<html>")),
      http.get(`${EUTILS}/esummary.fcgi`, () => HttpResponse.json({})),
      http.get(CROSSREF, async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    const user = await buildUser();
    const res = await server.post("/api/citations.online", user, {
      body: { query: "synthetic" },
    });
    expect(res.status).toEqual(200);
    expect((await res.json()).data).toEqual([]);
  }, 30000);

  it("looks up a DOI directly", async () => {
    mockSources();
    const user = await buildUser();
    const res = await server.post("/api/citations.online", user, {
      body: { query: "https://doi.org/10.1000/three" },
    });
    const { data } = await res.json();
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: "doi:10.1000/three",
      title: "Paper Three",
    });
  });

  it("requires authentication", async () => {
    const res = await server.post("/api/citations.online", {
      body: { query: "synthetic" },
    });
    expect(res.status).toEqual(401);
  });
});

describe("#citations.style", () => {
  /** A published share of a document set to MLA; styles come from cache. */
  async function sharedMla() {
    for (const id of ["modern-language-association", "apa"]) {
      await Redis.defaultClient.set(
        `citations:style:${id}`,
        JSON.stringify({ id, title: id, xml: `<style id="${id}"/>` }),
      );
    }
    const user = await buildUser();
    const document = await buildDocument({
      teamId: user.teamId,
      userId: user.id,
    });
    document.setPreference(
      DocumentPreference.CitationStyle,
      "modern-language-association",
    );
    await document.save();
    const share = await buildShare({
      teamId: user.teamId,
      userId: user.id,
      documentId: document.id,
    });
    return { user, document, share };
  }

  it("gives a signed-out reader the shared document's style", async () => {
    const { share, document } = await sharedMla();
    const res = await server.post("/api/citations.style", {
      body: {
        id: "modern-language-association",
        shareId: share.id,
        documentId: document.id,
      },
    });
    expect(res.status).toEqual(200);
    expect((await res.json()).data.id).toEqual("modern-language-association");
  });

  it("refuses a signed-out reader any other style", async () => {
    const { share, document } = await sharedMla();
    const res = await server.post("/api/citations.style", {
      body: { id: "apa", shareId: share.id, documentId: document.id },
    });
    expect(res.status).toEqual(403);
  });

  it("refuses a signed-out reader without a live share", async () => {
    const { share } = await sharedMla();
    const none = await server.post("/api/citations.style", {
      body: { id: "modern-language-association" },
    });
    expect(none.status).toEqual(401);
    await share.update({ published: false });
    const unpublished = await server.post("/api/citations.style", {
      body: { id: "modern-language-association", shareId: share.id },
    });
    expect(unpublished.status).toBeGreaterThanOrEqual(400);
  });

  it("gives a signed-in user any style", async () => {
    const { user } = await sharedMla();
    const res = await server.post("/api/citations.style", user, {
      body: { id: "apa" },
    });
    expect(res.status).toEqual(200);
  });
});
