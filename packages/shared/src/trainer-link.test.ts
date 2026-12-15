import { describe, expect, it } from "vitest";
import { findTrainerLinkSlug, linkEntryKind, trainerLinkUrl } from "./trainer-link.ts";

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
  it("TRN-02 -로 이은 slug 전체를 읽는다(#137)", () => {
    expect(findTrainerLinkSlug("vocals://t/dummy71-trainer")).toBe("dummy71-trainer");
    expect(findTrainerLinkSlug(`링크: ${trainerLinkUrl("a-b-c1")}\n`)).toBe("a-b-c1");
  });
  it("TRN-02 끝의 -·-- 뒤는 넣지 않고, -로 시작하면 null(#137)", () => {
    expect(findTrainerLinkSlug("vocals://t/dummy71-trainer-")).toBe("dummy71-trainer");
    expect(findTrainerLinkSlug("vocals://t/abc--def")).toBe("abc");
    expect(findTrainerLinkSlug("vocals://t/dummy71-trainer입니다")).toBe("dummy71-trainer");
    expect(findTrainerLinkSlug("vocals://t/-abc")).toBeNull();
  });
});

describe("linkEntryKind (TRN-02, PLT-02, PLT-07, ADM-02)", () => {
  const base = { approval_status: "approved", is_pilot: true, user_status: "active" } as const;
  it("PLT-02 approved·is_pilot·활동 중이면 pilot(시작하기)", () => {
    expect(linkEntryKind(base)).toBe("pilot");
  });
  it("PLT-07 파일럿이 아니면 일반 S-01(profile)", () => {
    expect(linkEntryKind({ ...base, is_pilot: false })).toBe("profile");
  });
  it.each(["pending", "rejected", "suspended"] as const)(
    "ADM-02 %s 트레이너는 볼 수 없음",
    (approval_status) => {
      expect(linkEntryKind({ ...base, approval_status })).toBe("unavailable");
    },
  );
  it("ADM-02 탈퇴(users.status withdrawn)·users 행을 못 읽음·없는 링크는 볼 수 없음", () => {
    expect(linkEntryKind({ ...base, user_status: "withdrawn" })).toBe("unavailable");
    expect(linkEntryKind({ ...base, user_status: null })).toBe("unavailable");
    expect(linkEntryKind(null)).toBe("unavailable");
  });
});
