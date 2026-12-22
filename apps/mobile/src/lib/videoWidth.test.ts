// 숙제 상세 예시 영상 너비(#160 HW-02, design.md VideoThumbnail)
import { exampleVideoWidth } from "./videoWidth";

describe("exampleVideoWidth — HW-02", () => {
  it("HW-02 1개는 화면 안 너비를 꽉 채운다", () => {
    expect(exampleVideoWidth(360, 20, 1)).toBe(320);
    expect(exampleVideoWidth(390, 20, 1)).toBe(350);
    expect(exampleVideoWidth(430, 20, 1)).toBe(390);
  });

  it("HW-02 2개 이상은 300, 화면 안 너비가 더 좁으면 그 너비", () => {
    expect(exampleVideoWidth(360, 20, 2)).toBe(300);
    expect(exampleVideoWidth(430, 20, 3)).toBe(300);
    expect(exampleVideoWidth(320, 20, 2)).toBe(280);
  });

  it("HW-02 창이 여백보다 좁아도 음수가 되지 않는다", () => {
    expect(exampleVideoWidth(30, 20, 1)).toBe(0);
    expect(exampleVideoWidth(30, 20, 2)).toBe(0);
  });
});
