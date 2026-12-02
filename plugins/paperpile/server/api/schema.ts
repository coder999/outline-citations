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
