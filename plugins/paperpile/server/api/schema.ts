import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";

export const PaperpileConnectSchema = BaseSchema.extend({
  body: z.object({
    /** A personal API key from Paperpile's settings. */
    apiKey: z.string().min(10).max(500),
  }),
});

export type PaperpileConnectReq = z.infer<typeof PaperpileConnectSchema>;

export const PaperpileSearchSchema = BaseSchema.extend({
  body: z.object({
    query: z.string().max(500).default(""),
  }),
});

export type PaperpileSearchReq = z.infer<typeof PaperpileSearchSchema>;

export const PaperpileItemsSchema = BaseSchema.extend({
  body: z.object({
    ids: z.array(z.string().max(200)).min(1).max(50),
  }),
});

export type PaperpileItemsReq = z.infer<typeof PaperpileItemsSchema>;

export const PaperpileSaveSchema = BaseSchema.extend({
  body: z.object({
    /** CSL-JSON papers to add to the library. */
    items: z
      .array(z.object({ id: z.string() }).passthrough())
      .min(1)
      .max(20),
  }),
});

export type PaperpileSaveReq = z.infer<typeof PaperpileSaveSchema>;
