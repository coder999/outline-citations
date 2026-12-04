import { Document } from "@server/models";
import { buildCollection, buildUser } from "@server/test/factories";
import DocumentImportTask from "./DocumentImportTask";

describe("DocumentImportTask", () => {
  it("imports content passed in memory", async () => {
    const user = await buildUser();
    const collection = await buildCollection({
      teamId: user.teamId,
      userId: user.id,
    });
    const result = await new DocumentImportTask().perform({
      userId: user.id,
      content: "<p>Hello from memory</p>",
      sourceMetadata: { fileName: "note.html", mimeType: "text/html" },
      collectionId: collection.id,
    });
    expect(result).toHaveProperty("documentId");
    const document = await Document.findByPk(
      (result as { documentId: string }).documentId
    );
    expect(document?.text).toContain("Hello from memory");
  });
});
