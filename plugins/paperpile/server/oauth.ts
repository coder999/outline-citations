import crypto from "node:crypto";
import env from "@server/env";
import Redis from "@server/storage/redis";
import fetch from "@server/utils/fetch";
import { Minute } from "@shared/utils/time";

// From https://api.paperpile.com/.well-known/oauth-authorization-server
// (checked 2026-12-02): PKCE S256, dynamic client registration, public
// clients, authorization_code only (no refresh tokens).
const ISSUER = "https://api.paperpile.com";
const AUTHORIZE = `${ISSUER}/api/oauth/authorize`;
const TOKEN = `${ISSUER}/api/oauth/token`;
const REGISTER = `${ISSUER}/api/oauth/register`;

type TokenResponse = {
  access_token: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
};

const base64url = (buf: Buffer) => buf.toString("base64url");

/** Where Paperpile sends the user back to, on this Outline. */
export const redirectUri = () => `${env.URL}/api/paperpile.callback`;

/**
 * Registers this Outline with Paperpile once (RFC 7591), so no admin has to
 * create an app. The client id is kept in Redis; if it is lost, a new one is
 * registered.
 *
 * @returns the client id.
 */
async function clientId(): Promise<string> {
  const key = `paperpile:oauth:client:${redirectUri()}`;
  const cached = await Redis.defaultClient.get(key);
  if (cached) {
    return cached;
  }
  const res = await fetch(REGISTER, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Outline",
      redirect_uris: [redirectUri()],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (!res.ok) {
    throw new Error(`Paperpile client registration ${res.status}`);
  }
  const { client_id } = (await res.json()) as { client_id: string };
  await Redis.defaultClient.set(key, client_id);
  return client_id;
}

/**
 * Starts a sign-in: makes the PKCE pair and a one-time state bound to the
 * user, valid for 10 minutes.
 *
 * @param userId the Outline user signing in.
 * @returns the Paperpile URL to send the user to.
 */
export async function authorizationUrl(userId: string): Promise<string> {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(
    crypto.createHash("sha256").update(verifier).digest()
  );
  const state = base64url(crypto.randomBytes(24));
  await Redis.defaultClient.set(
    `paperpile:oauth:state:${state}`,
    JSON.stringify({ userId, verifier }),
    "PX",
    10 * Minute.ms
  );
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: await clientId(),
    redirect_uri: redirectUri(),
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }).toString();
  return url.toString();
}

/**
 * Finishes a sign-in: redeems the state (once, for the same user) and
 * exchanges the code for a token.
 *
 * @param state the state Paperpile returned.
 * @param code the authorization code.
 * @param userId the Outline user completing the sign-in.
 * @returns the token response.
 */
export async function exchangeCode(
  state: string,
  code: string,
  userId: string
): Promise<TokenResponse> {
  const key = `paperpile:oauth:state:${state}`;
  const saved = await Redis.defaultClient.getdel(key);
  const pending = saved
    ? (JSON.parse(saved) as { userId: string; verifier: string })
    : undefined;
  if (!pending || pending.userId !== userId) {
    throw new Error("Invalid or expired sign-in state");
  }
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      client_id: await clientId(),
      code_verifier: pending.verifier,
    }).toString(),
  });
  if (!res.ok) {
    throw new Error(
      `Paperpile token exchange ${res.status}: ${(await res.text()).slice(0, 200)}`
    );
  }
  return (await res.json()) as TokenResponse;
}
