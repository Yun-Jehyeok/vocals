import { columnWidth } from "./webColumn";

describe("columnWidth (#194, design.md 2.7)", () => {
  it("NFR-01 웹: 창이 web-max-width(480)보다 좁으면 창 폭 그대로", () => {
    expect(columnWidth(375, "web")).toBe(375);
    expect(columnWidth(480, "web")).toBe(480);
  });

  it("NFR-01 웹: 창이 넓으면 web-max-width(480)", () => {
    expect(columnWidth(768, "web")).toBe(480);
    expect(columnWidth(1280, "web")).toBe(480);
  });

  it.each(["ios", "android"])("NFR-01 %s: 상한 없이 창 폭", (os) => {
    expect(columnWidth(1024, os)).toBe(1024);
  });
});
