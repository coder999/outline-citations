import Router from "@koa/router";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import type { Context } from "@server/types";
import { searchOnline } from "../online";
import { getStyle, searchStyles } from "../styles";
import * as T from "./schema";

const router = new Router();

router.post(
  "citations.styles",
  auth(),
  validate(T.CitationsStylesSchema),
  async (ctx: Context<T.CitationsStylesReq>) => {
    ctx.body = { data: await searchStyles(ctx.input.body.query) };
  },
);

router.post(
  "citations.style",
  auth(),
  validate(T.CitationsStyleSchema),
  async (ctx: Context<T.CitationsStyleReq>) => {
    ctx.body = { data: await getStyle(ctx.input.body.id) };
  },
);

router.post(
  "citations.online",
  auth(),
  validate(T.CitationsOnlineSchema),
  async (ctx: Context<T.CitationsOnlineReq>) => {
    ctx.body = { data: await searchOnline(ctx.input.body.query) };
  },
);

export default router;
