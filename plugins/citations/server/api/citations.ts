import Router from "@koa/router";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import type { Context } from "@server/types";
import { getStyle, searchStyles } from "../styles";
import * as T from "./schema";

const router = new Router();

router.post(
  "citations.styles",
  auth(),
  validate(T.CitationsStylesSchema),
  async (ctx: Context<T.CitationsStylesReq>) => {
    ctx.body = { data: await searchStyles(ctx.input.body.query) };
  }
);

router.post(
  "citations.style",
  auth(),
  validate(T.CitationsStyleSchema),
  async (ctx: Context<T.CitationsStyleReq>) => {
    ctx.body = { data: await getStyle(ctx.input.body.id) };
  }
);

export default router;
