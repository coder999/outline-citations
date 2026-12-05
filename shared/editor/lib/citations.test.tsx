import { renderToStaticMarkup } from "react-dom/server";
import { renderRuns } from "./citations";

describe("renderRuns", () => {
  it("isolates right-to-left text so the numbers after it keep their order", () => {
    const html = renderToStaticMarkup(
      <>
        {renderRuns([
          { text: "Writer J. (2001). صمام القلب الأبهري. " },
          { text: "מגזין הלב", italic: true },
          { text: ", 1, 1–9." },
        ])}
      </>
    );
    expect(html).toBe(
      "Writer J. (2001). <bdi>صمام القلب الأبهري</bdi>. <em><bdi>מגזין הלב</bdi></em>, 1, 1–9."
    );
  });

  it("leaves left-to-right text alone", () => {
    expect(
      renderToStaticMarkup(<>{renderRuns([{ text: "Über 心臓弁, 1–9." }])}</>)
    ).toBe("Über 心臓弁, 1–9.");
  });
});
