import { describe, expect, it } from "vitest";
import { findTrainerLinkSlug, trainerLinkUrl } from "./trainer-link.ts";

describe("trainerLinkUrl (TRN-02)", () => {
  it("TRN-02 link_slug로 vocals://t/<slug>를 만든다", () => {
    expect(trainerLinkUrl("a1b2c3d4e5f6")).toBe("vocals://t/a1b2c3d4e5f6");
  });
});

describe("findTrainerLinkSlug (MKT-01, TRN-02)", () => {
  it("MKT-01 공유 글 안의 링크에서 slug를 찾는다", () => {
    expect(findTrainerLinkSlug("안내\nvocals://t/abc123\n")).toBe("abc123");
  });
  it("MKT-01 slug는 영문 소문자·숫자가 아닌 글자에서 끝난다", () => {
    expect(findTrainerLinkSlug("vocals://t/abc123입니다")).toBe("abc123");
    expect(findTrainerLinkSlug("vocals://t/abc123.")).toBe("abc123");
  });
  it("MKT-01 링크가 여럿이면 처음 것", () => {
    expect(findTrainerLinkSlug("vocals://t/one1 vocals://t/two2")).toBe("one1");
  });
  it("MKT-01 형식이 다르거나 slug가 없으면 null", () => {
    expect(findTrainerLinkSlug("vocals://t/")).toBeNull();
    expect(findTrainerLinkSlug("vocals://t/ABC")).toBeNull();
    expect(findTrainerLinkSlug("https://vocals.example/t/abc")).toBeNull();
  });
  it("MKT-01 TRN-02 만든 링크를 다시 찾으면 같은 slug", () => {
    expect(findTrainerLinkSlug(trainerLinkUrl("qa81pilot001"))).toBe("qa81pilot001");
  });
});
