import { normalizeZoteroCsl } from "./normalize";

describe("normalizeZoteroCsl", () => {
  it("maps journalAbbreviation to container-title-short", () => {
    expect(
      normalizeZoteroCsl(
        {
          id: "999/ABCD2345",
          "container-title": "New England Journal of Medicine",
          journalAbbreviation: "N Engl J Med",
        },
        123,
      ),
    ).toEqual({
      id: "123/ABCD2345",
      "container-title": "New England Journal of Medicine",
      "container-title-short": "N Engl J Med",
    });
  });

  it("keeps an existing short title", () => {
    expect(
      normalizeZoteroCsl(
        {
          id: "1/A",
          "container-title-short": "NEJM",
          journalAbbreviation: "N Engl J Med",
        },
        1,
      )["container-title-short"],
    ).toBe("NEJM");
  });
});
