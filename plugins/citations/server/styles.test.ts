import { independentParent, styleTitle } from "./styles";

describe("independentParent", () => {
  it("finds the parent of a dependent style in either attribute order", () => {
    expect(
      independentParent(
        '<link href="http://www.zotero.org/styles/american-medical-association" rel="independent-parent"/>',
      ),
    ).toBe("american-medical-association");
    expect(
      independentParent(
        '<link rel="independent-parent" href="http://www.zotero.org/styles/apa"/>',
      ),
    ).toBe("apa");
  });

  it("ignores template and self links", () => {
    expect(
      independentParent(
        '<link href="http://www.zotero.org/styles/jacc" rel="self"/><link href="http://www.zotero.org/styles/american-medical-association" rel="template"/>',
      ),
    ).toBeUndefined();
  });

  it("reads the title", () => {
    expect(styleTitle("<info><title>Circulation</title>")).toBe("Circulation");
  });
});
