import { describe, expect, it } from "vitest";
import {
  codePointLength,
  isOwnProfileImageUrl,
  isSignupRole,
  normalizeBusinessInfo,
  normalizeNickname,
  profileImagePath,
  SIGNUP_ROLES,
} from "./signup.ts";

describe("SIGNUP_ROLES (AUTH-02)", () => {
  it("AUTH-02 student·trainer만 가입 역할이다", () => {
    expect(SIGNUP_ROLES).toEqual(["student", "trainer"]);
    expect(isSignupRole("student")).toBe(true);
    expect(isSignupRole("admin")).toBe(false);
    expect(isSignupRole(undefined)).toBe(false);
  });
});

describe("normalizeNickname (AUTH-06, 팀장 결정 2)", () => {
  it("AUTH-06 코드 포인트로 센다", () => {
    expect(codePointLength("🎤🎵")).toBe(2);
    expect(normalizeNickname(" 🎤🎵 ")).toBe("🎤🎵");
    expect(normalizeNickname("🎤")).toBeNull();
  });
});

describe("normalizeBusinessInfo (AUTH-04, 팀장 결정 3)", () => {
  it("AUTH-04 사업자는 하이픈을 뺀 10자리, 개인은 번호 없음", () => {
    expect(
      normalizeBusinessInfo({
        business_type: "sole_proprietor",
        business_registration_no: "123-45-67890",
      }),
    ).toEqual({ business_type: "sole_proprietor", business_registration_no: "1234567890" });
    expect(normalizeBusinessInfo({ business_type: "individual" })).toEqual({
      business_type: "individual",
      business_registration_no: null,
    });
    expect(
      normalizeBusinessInfo({ business_type: "corporation", business_registration_no: "12345" }),
    ).toBeNull();
  });
});

describe("isOwnProfileImageUrl (AUTH-06, 팀장 결정 4)", () => {
  const me = "00000000-0000-4000-8000-000000000001";
  const base = "https://abc123.supabase.co/storage/v1/object/public/profile-images";
  it("AUTH-06 본인 폴더 공개 주소만 받는다", () => {
    expect(isOwnProfileImageUrl(`${base}/${me}/f.jpg`, me)).toBe(true);
    expect(isOwnProfileImageUrl(`${base}/${me}/../x/f.jpg`, me)).toBe(false);
    expect(isOwnProfileImageUrl(`${base}/${me}/`, me)).toBe(false);
    expect(isOwnProfileImageUrl(`https://example.com/x/${me}/f.jpg`, me)).toBe(false);
    expect(isOwnProfileImageUrl(`${base}/other/f.jpg`, me)).toBe(false);
  });
  it("AUTH-06 저장 위치는 <user_id>/<uuid>.<확장자>", () => {
    expect(profileImagePath(me, "u", "jpg")).toBe(`${me}/u.jpg`);
  });
});
