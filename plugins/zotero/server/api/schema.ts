import { z } from "zod";
import { BaseSchema } from "@server/routes/api/schema";

export const ZoteroConnectSchema = BaseSchema.extend({
  body: z.object({
    /** A personal API key from Zotero's settings. */
    apiKey: z.string().min(10).max(500),
  }),
});

export type ZoteroConnectReq = z.infer<typeof ZoteroConnectSchema>;

export const ZoteroSearchSchema = BaseSchema.extend({
  body: z.object({
    query: z.string().max(500).default(""),
  }),
});

export type ZoteroSearchReq = z.infer<typeof ZoteroSearchSchema>;

export const ZoteroItemsSchema = BaseSchema.extend({
  body: z.object({
    ids: z.array(z.string().max(200)).min(1).max(50),
  }),
});

export type ZoteroItemsReq = z.infer<typeof ZoteroItemsSchema>;

export const ZoteroSaveSchema = BaseSchema.extend({
  body: z.object({
    /** CSL-JSON papers to add to the library. */
    items: z
      .array(z.object({ id: z.string() }).passthrough())
      .min(1)
      .max(20),
  }),
});

export type ZoteroSaveReq = z.infer<typeof ZoteroSaveSchema>;
