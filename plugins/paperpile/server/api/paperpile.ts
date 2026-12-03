import Router from "@koa/router";
import { IntegrationService } from "@shared/types";
import { ValidationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import { IntegrationAuthentication } from "@server/models";
import type { Context } from "@server/types";
import { Paperpile } from "../paperpile";
import * as T from "./schema";

const router = new Router();

/**
 * Finds the user's stored Paperpile credential.
 *
 * @param userId the user.
 * @returns the credential, if connected.
 */
const findAuth = (userId: string) =>
  IntegrationAuthentication.findOne({
    where: { service: IntegrationService.Paperpile, userId },
  });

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
    // One connection per user; the key is encrypted at rest.
    await IntegrationAuthentication.destroy({
      where: { service: IntegrationService.Paperpile, userId: user.id },
    });
    await IntegrationAuthentication.create({
      service: IntegrationService.Paperpile,
      userId: user.id,
      teamId: user.teamId,
      token: apiKey,
    });
    ctx.body = { success: true };
  },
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
      ctx.input.body.query,
    );
    ctx.body = { data: items };
  },
);

router.post(
  "paperpile.items",
  auth(),
  validate(T.PaperpileItemsSchema),
  async (ctx: Context<T.PaperpileItemsReq>) => {
    const authentication = await findAuth(ctx.auth.user.id);
    if (!authentication) {
      throw ValidationError("Paperpile is not connected");
    }
    ctx.body = {
      data: await new Paperpile(authentication.token).getItems(
        ctx.input.body.ids,
      ),
    };
  },
);

router.post(
  "paperpile.save",
  auth(),
  validate(T.PaperpileSaveSchema),
  async (ctx: Context<T.PaperpileSaveReq>) => {
    const authentication = await findAuth(ctx.auth.user.id);
    if (!authentication) {
      throw ValidationError("Paperpile is not connected");
    }
    ctx.body = {
      data: await new Paperpile(authentication.token).save(
        ctx.input.body.items,
      ),
    };
  },
);

export default router;
