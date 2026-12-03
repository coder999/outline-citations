import Router from "@koa/router";
import { IntegrationService } from "@shared/types";
import { ValidationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import { IntegrationAuthentication } from "@server/models";
import type { Context } from "@server/types";
import { Zotero } from "../zotero";
import * as T from "./schema";

const router = new Router();

/**
 * Finds the user's stored Zotero credential.
 *
 * @param userId the user.
 * @returns the credential, if connected.
 */
const findAuth = (userId: string) =>
  IntegrationAuthentication.findOne({
    where: { service: IntegrationService.Zotero, userId },
  });

router.post(
  "zotero.connect",
  auth(),
  validate(T.ZoteroConnectSchema),
  async (ctx: Context<T.ZoteroConnectReq>) => {
    const { user } = ctx.auth;
    const { apiKey } = ctx.input.body;
    if (!(await new Zotero(apiKey).verify())) {
      throw ValidationError("Zotero did not accept that API key");
    }
    // One connection per user; the key is encrypted at rest.
    await IntegrationAuthentication.destroy({
      where: { service: IntegrationService.Zotero, userId: user.id },
    });
    await IntegrationAuthentication.create({
      service: IntegrationService.Zotero,
      userId: user.id,
      teamId: user.teamId,
      token: apiKey,
    });
    ctx.body = { success: true };
  },
);

router.post("zotero.disconnect", auth(), async (ctx: Context) => {
  const { user } = ctx.auth;
  await IntegrationAuthentication.destroy({
    where: { service: IntegrationService.Zotero, userId: user.id },
  });
  ctx.body = { success: true };
});

router.post("zotero.status", auth(), async (ctx: Context) => {
  ctx.body = { data: { connected: !!(await findAuth(ctx.auth.user.id)) } };
});

router.post(
  "zotero.search",
  auth(),
  validate(T.ZoteroSearchSchema),
  async (ctx: Context<T.ZoteroSearchReq>) => {
    const authentication = await findAuth(ctx.auth.user.id);
    if (!authentication) {
      throw ValidationError("Zotero is not connected");
    }
    const items = await new Zotero(authentication.token).search(
      ctx.input.body.query,
    );
    ctx.body = { data: items };
  },
);

router.post(
  "zotero.items",
  auth(),
  validate(T.ZoteroItemsSchema),
  async (ctx: Context<T.ZoteroItemsReq>) => {
    const authentication = await findAuth(ctx.auth.user.id);
    if (!authentication) {
      throw ValidationError("Zotero is not connected");
    }
    ctx.body = {
      data: await new Zotero(authentication.token).getItems(ctx.input.body.ids),
    };
  },
);

router.post(
  "zotero.save",
  auth(),
  validate(T.ZoteroSaveSchema),
  async (ctx: Context<T.ZoteroSaveReq>) => {
    const authentication = await findAuth(ctx.auth.user.id);
    if (!authentication) {
      throw ValidationError("Zotero is not connected");
    }
    ctx.body = {
      data: await new Zotero(authentication.token).save(ctx.input.body.items),
    };
  },
);

export default router;
