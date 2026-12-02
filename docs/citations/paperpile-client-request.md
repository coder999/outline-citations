# Request to Paperpile: an OAuth client id

Draft, 2026-12-02. Not sent yet; Mark sends it. Why it is needed:
Paperpile's OAuth registration endpoint answers 403 to every client (see the
risk table in `PLAN.md`). The sign-in flow is built and parked on branch
`paperpile-oauth`; with an issued client id, `clientId()` there reads it from
settings instead of registering.

---

**Subject:** OAuth client registration for an open-source Outline citation plugin

Hi Paperpile team,

I'm building Paperpile support into Outline (an open-source team wiki) as a
plugin: users search their library and insert citations, and Word export
writes Paperpile fields that your add-in can refresh. It works today with
personal API keys.

To let users sign in instead, could you register an OAuth client for it? Your
registration endpoint (`api.paperpile.com/api/oauth/register`) returns 403 for
us.

- Public client, PKCE S256, authorization-code grant
- Redirect URI: `https://<outline-host>/api/paperpile.callback`. Each
  self-hosted Outline has its own host, so a pattern or per-instance
  registration would help.

Two questions:

1. Do tokens from that server work on the REST API (`/v1/search`,
   `/v1/references`)?
2. Is there a refresh-token grant?

Code: https://github.com/coder999/outline-citations

Thanks!
