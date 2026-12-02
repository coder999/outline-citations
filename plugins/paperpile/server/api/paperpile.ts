import Router from "@koa/router";
import { addSeconds } from "date-fns";
import { toError } from "@shared/utils/error";
import Logger from "@server/logging/Logger";
import type { User } from "@server/models";
import { IntegrationService } from "@shared/types";
import { ValidationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import { IntegrationAuthentication } from "@server/models";
import type { Context } from "@server/types";
import { authorizationUrl, exchangeCode } from "../oauth";
import { Paperpile } from "../paperpile";
import * as T from "./schema";

const router = new Router();

/**
 * Finds the user's stored Paperpile credential.
 *
 * @param userId the user.
 * @returns the credential, if connected.
 */
const findAuth = async (userId: string) => {
  const found = await IntegrationAuthentication.findOne({
    where: { service: IntegrationService.Paperpile, userId },
  });
  // A sign-in token has no refresh token, so once expired the user signs in
  // again; an API key has no expiry.
  return found && (!found.expiresAt || found.expiresAt > new Date())
    ? found
    : null;
};

/**
 * Stores the user's Paperpile credential, replacing any earlier one.
 *
 * @param user the user.
 * @param token the API key or access token, encrypted at rest.
 * @param expiresAt when a sign-in token expires.
 */
const saveAuth = async (user: User, token: string, expiresAt?: Date) => {
  await IntegrationAuthentication.destroy({
    where: { service: IntegrationService.Paperpile, userId: user.id },
  });
  await IntegrationAuthentication.create({
    service: IntegrationService.Paperpile,
    userId: user.id,
    teamId: user.teamId,
    token,
    expiresAt,
  });
};

const settingsUrl = (params: Record<string, string>) =>
  `/settings/paperpile?${new URLSearchParams(params).toString()}`;

router.post("paperpile.authorize", auth(), async (ctx: Context) => {
  ctx.body = { data: { url: await authorizationUrl(ctx.auth.user.id) } };
});

router.get(
  "paperpile.callback",
  auth(),
  validate(T.PaperpileCallbackSchema),
  async (ctx: Context<T.PaperpileCallbackReq>) => {
    const { user } = ctx.auth;
    const { code, state, error } = ctx.input.query;
    if (error || !code || !state) {
      ctx.redirect(settingsUrl({ error: error ?? "missing_code" }));
      return;
    }
    try {
      const token = await exchangeCode(state, code, user.id);
      // Paperpile's OAuth server names only its MCP server as the resource,
      // so check the REST API takes the token before relying on it.
      const status = await new Paperpile(token.access_token).probe();
      if (status !== 200) {
        Logger.warn("Paperpile REST API refused the sign-in token", {
          status,
          scope: token.scope,
          expiresIn: token.expires_in,
        });
        ctx.redirect(settingsUrl({ error: `rest_${status}` }));
        return;
      }
      await saveAuth(
        user,
        token.access_token,
        token.expires_in ? addSeconds(new Date(), token.expires_in) : undefined
      );
      ctx.redirect(settingsUrl({ connected: "1" }));
    } catch (err) {
      Logger.error("Paperpile sign-in failed", toError(err));
      ctx.redirect(settingsUrl({ error: "sign_in_failed" }));
    }
  }
);

router.post(
  "paperpile.connect",
  auth(),
  validate(T.PaperpileConnectSchema),
  async (ctx: Context<T.PaperpileConnectReq>) => {
    const { user } = ctx.auth;
    const { apiKey } = ctx.input.body;
    if (!(await new Paperpile(apiKey).verify())) {
      throw ValidationError("Paperpile did not accept that API key");
    }
    await saveAuth(user, apiKey);
    ctx.body = { success: true };
  }
);

router.post("paperpile.disconnect", auth(), async (ctx: Context) => {
  const { user } = ctx.auth;
  await IntegrationAuthentication.destroy({
    where: { service: IntegrationService.Paperpile, userId: user.id },
  });
  ctx.body = { success: true };
});

router.post("paperpile.status", auth(), async (ctx: Context) => {
  ctx.body = { data: { connected: !!(await findAuth(ctx.auth.user.id)) } };
});

router.post(
  "paperpile.search",
  auth(),
  validate(T.PaperpileSearchSchema),
  async (ctx: Context<T.PaperpileSearchReq>) => {
    const authentication = await findAuth(ctx.auth.user.id);
    if (!authentication) {
      throw ValidationError("Paperpile is not connected");
    }
    const items = await new Paperpile(authentication.token).search(
      ctx.input.body.query
    );
    ctx.body = { data: items };
  }
);

export default router;
