import { http, HttpResponse } from "msw";
import { IntegrationService } from "@shared/types";
import { IntegrationAuthentication } from "@server/models";
import { buildUser } from "@server/test/factories";
import { server as msw } from "@server/test/msw";
import { getTestServer } from "@server/test/support";

const server = getTestServer();
const API = "https://api.zotero.org";
const KEY = "test-zotero-key-123";
const READ_NOTHING_KEY = "test-zotero-key-no-library";
const USER_ID = 42;

// Zotero's CSL-JSON id starts with an internal library number, not the user id.
const item = {
  id: "9999/ABCD2345",
  type: "article-journal",
  title: "A synthetic paper",
  "container-title": "New England Journal of Medicine",
  journalAbbreviation: "N Engl J Med",
};

/** Answers like the Zotero Web API v3. */
function mockZotero() {
  msw.use(
    http.get(`${API}/keys/current`, ({ request }) => {
      const key = request.headers.get("zotero-api-key");
      if (key === KEY) {
        return HttpResponse.json({
          userID: USER_ID,
          access: { user: { library: true } },
        });
      }
      if (key === READ_NOTHING_KEY) {
        return HttpResponse.json({ userID: USER_ID, access: {} });
      }
      return new HttpResponse(null, { status: 403 });
    }),
    http.get(`${API}/users/${USER_ID}/items/top`, () =>
      HttpResponse.json({ items: [item] }),
    ),
    http.get(`${API}/users/${USER_ID}/items`, ({ request }) => {
      const keys = new URL(request.url).searchParams.get("itemKey") ?? "";
      return HttpResponse.json({
        items: keys.split(",").includes("ABCD2345") ? [item] : [],
      });
    }),
  );
}

async function connectedUser() {
  const user = await buildUser();
  await IntegrationAuthentication.create({
    service: IntegrationService.Zotero,
    userId: user.id,
    teamId: user.teamId,
    token: KEY,
  });
  return user;
}

beforeEach(mockZotero);

describe("#zotero.connect", () => {
  it("refuses a key Zotero rejects", async () => {
    const user = await buildUser();
    const res = await server.post("/api/zotero.connect", user, {
      body: { apiKey: "wrong-zotero-key-123" },
    });
    expect(res.status).toEqual(400);
  });

  it("refuses a key that cannot read the library", async () => {
    const user = await buildUser();
    const res = await server.post("/api/zotero.connect", user, {
      body: { apiKey: READ_NOTHING_KEY },
    });
    expect(res.status).toEqual(400);
  });

  it("stores an accepted key", async () => {
    const user = await buildUser();
    const res = await server.post("/api/zotero.connect", user, {
      body: { apiKey: KEY },
    });
    expect(res.status).toEqual(200);
    const status = await server.post("/api/zotero.status", user);
    expect((await status.json()).data.connected).toBe(true);
  });
});

describe("#zotero.search", () => {
  it("returns standard CSL-JSON with a userID/itemKey id", async () => {
    const user = await connectedUser();
    const res = await server.post("/api/zotero.search", user, {
      body: { query: "synthetic" },
    });
    const { data } = await res.json();
    expect(res.status).toEqual(200);
    expect(data).toEqual([
      {
        id: `${USER_ID}/ABCD2345`,
        type: "article-journal",
        title: "A synthetic paper",
        "container-title": "New England Journal of Medicine",
        "container-title-short": "N Engl J Med",
      },
    ]);
  });

  it("needs a connection", async () => {
    const user = await buildUser();
    const res = await server.post("/api/zotero.search", user, {
      body: { query: "synthetic" },
    });
    expect(res.status).toEqual(400);
  });
});

describe("#zotero.items", () => {
  it("fetches by id, whatever library number the id carries", async () => {
    const user = await connectedUser();
    const res = await server.post("/api/zotero.items", user, {
      body: { ids: ["9999/ABCD2345", `${USER_ID}/GONE2345`] },
    });
    const { data } = await res.json();
    expect(data.map((i: { id: string }) => i.id)).toEqual([
      `${USER_ID}/ABCD2345`,
    ]);
  });
});

describe("#zotero.disconnect", () => {
  it("removes the key", async () => {
    const user = await connectedUser();
    await server.post("/api/zotero.disconnect", user);
    const status = await server.post("/api/zotero.status", user);
    expect((await status.json()).data.connected).toBe(false);
  });
});

describe("#zotero.save", () => {
  it("creates Zotero items and returns them as CSL-JSON in order", async () => {
    let posted: { itemType: string; title: string }[] = [];
    msw.use(
      http.post(`${API}/users/${USER_ID}/items`, async ({ request }) => {
        posted = (await request.json()) as typeof posted;
        return HttpResponse.json({
          successful: { "0": { key: "ABCD2345" } },
          failed: { "1": { code: 400, message: "bad" } },
        });
      }),
    );
    const user = await connectedUser();
    const res = await server.post("/api/zotero.save", user, {
      body: {
        items: [
          { id: "doi:10.1000/one", title: "A synthetic paper" },
          { id: "doi:10.1000/two", title: "Refused" },
        ],
      },
    });
    const { data } = await res.json();
    expect(posted.map((i) => i.itemType)).toEqual([
      "journalArticle",
      "journalArticle",
    ]);
    expect(data).toHaveLength(2);
    expect(data[0]).toMatchObject({ id: `${USER_ID}/ABCD2345` });
    expect(data[1]).toBeNull();
  });

  it("reuses an item with the same DOI instead of adding a duplicate", async () => {
    let posted = false;
    msw.use(
      http.get(`${API}/users/${USER_ID}/items/top`, () =>
        HttpResponse.json({ items: [{ ...item, DOI: "10.1000/One" }] }),
      ),
      http.post(`${API}/users/${USER_ID}/items`, () => {
        posted = true;
        return HttpResponse.json({ successful: {}, failed: {} });
      }),
    );
    const user = await connectedUser();
    const res = await server.post("/api/zotero.save", user, {
      body: {
        items: [
          { id: "doi:10.1000/one", DOI: "10.1000/ONE", title: item.title },
        ],
      },
    });
    const { data } = await res.json();
    expect(posted).toBe(false);
    expect(data).toEqual([
      expect.objectContaining({ id: `${USER_ID}/ABCD2345` }),
    ]);
  });
});
