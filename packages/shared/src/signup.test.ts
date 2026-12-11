import { describe, expect, it } from "vitest";
import {
  codePointLength,
  isOwnProfileImageUrl,
  isSignupRole,
  normalizeBusinessInfo,
  normalizeNickname,
  normalizeTrainerProfileText,
  profileImagePath,
  profileImagePathFromUrl,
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

describe("normalizeTrainerProfileText (TRN-01, 팀장 결정 6)", () => {
  const base = { display_name: "한소리", career: "", bio: "", lesson_place: "" };
  it("TRN-01 이름은 앞뒤 공백을 지우고 1~20자, 빈 경력·소개글·레슨 장소는 null", () => {
    expect(normalizeTrainerProfileText({ ...base, display_name: ` ${"가".repeat(20)} ` })).toEqual({
      ok: true,
      value: { display_name: "가".repeat(20), career: null, bio: null, lesson_place: null },
    });
  });
  it("TRN-01 이름 비움·공백뿐은 required, 21자는 too_long", () => {
    expect(normalizeTrainerProfileText({ ...base, display_name: "   " })).toEqual({
      ok: false,
      errors: { display_name: "required" },
    });
    expect(normalizeTrainerProfileText({ ...base, display_name: "가".repeat(21) })).toEqual({
      ok: false,
      errors: { display_name: "too_long" },
    });
  });
  it("TRN-01 경력·소개글 1,000자, 레슨 장소 200자까지(경계값 포함)", () => {
    const ok = normalizeTrainerProfileText({
      ...base,
      career: "다".repeat(1000),
      bio: "나".repeat(1000),
      lesson_place: "라".repeat(200),
    });
    expect(ok.ok).toBe(true);
    expect(
      normalizeTrainerProfileText({
        ...base,
        career: "다".repeat(1001),
        bio: "나".repeat(1001),
        lesson_place: "라".repeat(201),
      }),
    ).toEqual({
      ok: false,
      errors: { career: "too_long", bio: "too_long", lesson_place: "too_long" },
    });
  });
});

describe("profileImagePathFromUrl (TRN-01, 팀장 결정 4)", () => {
  const me = "11111111-1111-4111-8111-111111111111";
  const url = (p: string) =>
    `https://abcref.supabase.co/storage/v1/object/public/profile-images/${p}`;
  it("TRN-01 내 폴더 주소면 저장 위치, 아니면 null", () => {
    expect(profileImagePathFromUrl(url(`${me}/a.jpg`), me)).toBe(`${me}/a.jpg`);
    expect(profileImagePathFromUrl(url(`other/a.jpg`), me)).toBeNull();
    expect(profileImagePathFromUrl("https://example.com/a.jpg", me)).toBeNull();
    expect(profileImagePathFromUrl(null, me)).toBeNull();
  });
});
