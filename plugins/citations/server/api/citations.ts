import Router from "@koa/router";
import { DocumentPreference, TeamPreference } from "@shared/types";
import { loadPublicShare } from "@server/commands/shareLoader";
import { AuthenticationError, AuthorizationError } from "@server/errors";
import auth from "@server/middlewares/authentication";
import validate from "@server/middlewares/validate";
import type { Context } from "@server/types";
import { getTeamFromContext } from "@server/utils/passport";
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
  auth({ optional: true }),
  validate(T.CitationsStyleSchema),
  async (ctx: Context<T.CitationsStyleReq>) => {
    const { id, shareId, documentId } = ctx.input.body;
    if (!ctx.auth.user) {
      // Signed out: only the style a published share's document uses.
      if (!shareId) {
        throw AuthenticationError();
      }
      const team = await getTeamFromContext(ctx, { includeOAuthState: false });
      const { share, document } = await loadPublicShare({
        id: shareId,
        documentId,
        teamId: team?.id,
      });
      const shared =
        document?.getPreference(DocumentPreference.CitationStyle) ||
        share.team.getPreference(TeamPreference.CitationStyle);
      if (id !== shared) {
        throw AuthorizationError();
      }
    }
    ctx.body = { data: await getStyle(id) };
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
