import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";

const styleId = z
  .string()
  .max(255)
  .regex(/^[a-z0-9-]+$/);

export const CitationsStylesSchema = BaseSchema.extend({
  body: z.object({ query: z.string().max(200) }),
});

export type CitationsStylesReq = z.infer<typeof CitationsStylesSchema>;

export const CitationsStyleSchema = BaseSchema.extend({
  body: z.object({
    id: styleId,
    /** Lets a signed-out reader of a share fetch the shared document's style. */
    shareId: z.string().max(255).optional(),
    documentId: z.string().uuid().optional(),
  }),
});

export type CitationsStyleReq = z.infer<typeof CitationsStyleSchema>;

export const CitationsOnlineSchema = BaseSchema.extend({
  body: z.object({ query: z.string().max(500) }),
});

export type CitationsOnlineReq = z.infer<typeof CitationsOnlineSchema>;
