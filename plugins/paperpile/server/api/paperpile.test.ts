import { http, HttpResponse } from "msw";
import { IntegrationService } from "@shared/types";
import { IntegrationAuthentication } from "@server/models";
import { buildUser } from "@server/test/factories";
import { server as msw } from "@server/test/msw";
import { getTestServer } from "@server/test/support";

const server = getTestServer();
const API = "https://api.paperpile.com/v1";
const KEY = "test-api-key-123";

const reference = {
  id: "00000000-0000-0000-0000-000000000001",
  citekey: "Doe2020-ab",
  title: "A synthetic paper",
  pubtype: "PP_ARTICLE",
};

/** Answers like Paperpile, accepting only KEY. */
function mockPaperpile() {
  const authed = (request: Request) =>
    request.headers.get("authorization") === `Bearer ${KEY}`;
  msw.use(
    http.get(`${API}/references`, ({ request }) =>
      authed(request)
        ? HttpResponse.json({ data: [reference] })
        : new HttpResponse(null, { status: 401 }),
    ),
    http.get(`${API}/search`, () =>
      HttpResponse.json({ data: [{ referenceId: reference.id }] }),
    ),
    http.get(`${API}/references/:id`, ({ params }) =>
      params.id === reference.id
        ? HttpResponse.json({ data: reference })
        : new HttpResponse(null, { status: 404 }),
    ),
  );
}

async function connectedUser() {
  const user = await buildUser();
  await IntegrationAuthentication.create({
    service: IntegrationService.Paperpile,
    userId: user.id,
    teamId: user.teamId,
    token: KEY,
  });
  return user;
}

beforeEach(mockPaperpile);

describe("#paperpile.connect", () => {
  it("refuses a key Paperpile rejects", async () => {
    const user = await buildUser();
    const res = await server.post("/api/paperpile.connect", user, {
      body: { apiKey: "wrong-api-key-123" },
    });
    expect(res.status).toEqual(400);
  });

  it("stores an accepted key, once per user", async () => {
    const user = await buildUser();
    for (let i = 0; i < 2; i++) {
      const res = await server.post("/api/paperpile.connect", user, {
        body: { apiKey: KEY },
      });
      expect(res.status).toEqual(200);
    }
    expect(
      await IntegrationAuthentication.count({
        where: { service: IntegrationService.Paperpile, userId: user.id },
      }),
    ).toEqual(1);
    const status = await server.post("/api/paperpile.status", user);
    expect((await status.json()).data.connected).toBe(true);
  });

  it("requires authentication", async () => {
    const res = await server.post("/api/paperpile.connect", {
      body: { apiKey: KEY },
    });
    expect(res.status).toEqual(401);
  });
});

describe("#paperpile.search", () => {
  it("returns CSL-JSON", async () => {
    const user = await connectedUser();
    const res = await server.post("/api/paperpile.search", user, {
      body: { query: "synthetic" },
    });
    const { data } = await res.json();
    expect(res.status).toEqual(200);
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: reference.id,
      title: reference.title,
      "citation-key": reference.citekey,
    });
  });

  it("needs a connection", async () => {
    const user = await buildUser();
    const res = await server.post("/api/paperpile.search", user, {
      body: { query: "synthetic" },
    });
    expect(res.status).toEqual(400);
  });
});

describe("#paperpile.items", () => {
  it("fetches by id and skips references no longer in the library", async () => {
    const user = await connectedUser();
    const res = await server.post("/api/paperpile.items", user, {
      body: { ids: [reference.id, "deleted"] },
    });
    const { data } = await res.json();
    expect(data.map((item: { id: string }) => item.id)).toEqual([reference.id]);
  });

  it("does not use another user's connection", async () => {
    await connectedUser();
    const other = await buildUser();
    const res = await server.post("/api/paperpile.items", other, {
      body: { ids: [reference.id] },
    });
    expect(res.status).toEqual(400);
  });
});

describe("#paperpile.disconnect", () => {
  it("removes the key", async () => {
    const user = await connectedUser();
    await server.post("/api/paperpile.disconnect", user);
    const status = await server.post("/api/paperpile.status", user);
    expect((await status.json()).data.connected).toBe(false);
  });
});
