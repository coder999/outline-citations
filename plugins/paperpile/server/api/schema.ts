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

export const PaperpileCallbackSchema = BaseSchema.extend({
  query: z.object({
    code: z.string().max(2000).optional(),
    state: z.string().max(200).optional(),
    error: z.string().max(200).optional(),
  }),
});

export type PaperpileCallbackReq = z.infer<typeof PaperpileCallbackSchema>;
