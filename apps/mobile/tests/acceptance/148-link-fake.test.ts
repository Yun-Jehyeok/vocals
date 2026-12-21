// #148 앱 테스트 대역(148-link-fake.ts)이 DB 계약대로 동작하는지(QA). 대역이 틀리면 앱 인수 테스트(148·81·124·134·137)의 판정이 틀린다.
// DB 쪽 판정(실제 권한·함수)은 supabase/tests/acceptance/148-link-slug-private.test.ts. 여기 결과가 그 판정과 같아야 한다.
import { createFrom, type Tables } from "./63-postgrest-fake";
import { linkRpc, withColumnGrants } from "./148-link-fake";

const T1 = "00000000-0000-4148-8148-000000000001";
const T2 = "00000000-0000-4148-8148-000000000002";
const T3 = "00000000-0000-4148-8148-000000000003";
const S1 = "00000000-0000-4148-8148-000000000009";

function world(): Tables {
  const profile = (user_id: string, slug: string, approval: string, pilot: boolean) => ({
    user_id,
    display_name: `이름${slug}`,
    bio: null,
    career: null,
    lesson_place: null,
    region_id: 1,
    link_slug: slug,
    approval_status: approval,
    is_pilot: pilot,
    listed: false,
    approved_at: null,
    created_at: "2026-12-01T00:00:00Z",
  });
  return {
    users: [
      { id: T1, role: "trainer", nickname: "일", profile_image_url: null, status: "active" },
      { id: T2, role: "trainer", nickname: "이", profile_image_url: null, status: "withdrawn" },
      { id: T3, role: "trainer", nickname: "삼", profile_image_url: null, status: "active" },
      { id: S1, role: "student", nickname: "학생", profile_image_url: null, status: "active" },
    ],
    trainer_profiles: [
      profile(T1, "abc123def456", "approved", true),
      profile(T2, "withdrawn001", "approved", true),
      profile(T3, "pending00001", "pending", false),
    ],
    enrollments: [],
  };
}

function setup() {
  const tables = world();
  const violations: string[] = [];
  const from = withColumnGrants(
    createFrom(() => tables),
    () => tables,
    (v) => void violations.push(v),
  );
  return { tables, violations, from };
}

describe("#148 대역: trainer_profiles.link_slug 컬럼 읽기 권한(withColumnGrants)", () => {
  it.each([
    [
      "select link_slug",
      (f: ReturnType<typeof setup>["from"]) => f("trainer_profiles").select("user_id, link_slug"),
    ],
    ["select *", (f: ReturnType<typeof setup>["from"]) => f("trainer_profiles").select("*")],
    [
      "eq link_slug",
      (f: ReturnType<typeof setup>["from"]) =>
        f("trainer_profiles").select("user_id").eq("link_slug", "abc123def456"),
    ],
    [
      "match link_slug",
      (f: ReturnType<typeof setup>["from"]) =>
        f("trainer_profiles").select("user_id").match({ link_slug: "abc123def456" }),
    ],
    [
      "or link_slug",
      (f: ReturnType<typeof setup>["from"]) =>
        f("trainer_profiles").select("user_id").or("link_slug.eq.abc123def456,listed.eq.true"),
    ],
    [
      "ilike link_slug",
      (f: ReturnType<typeof setup>["from"]) =>
        f("trainer_profiles").select("user_id").ilike("link_slug", "abc%"),
    ],
    [
      "order link_slug",
      (f: ReturnType<typeof setup>["from"]) =>
        f("trainer_profiles").select("user_id").order("link_slug"),
    ],
    [
      "embed trainer_profiles(*)",
      (f: ReturnType<typeof setup>["from"]) => f("users").select("id, trainer_profiles(*)"),
    ],
    [
      "embed trainer_profiles(link_slug)",
      (f: ReturnType<typeof setup>["from"]) =>
        f("users").select("id, trainer_profiles(display_name, link_slug)"),
    ],
    [
      "embed 필터 trainer_profiles.link_slug",
      (f: ReturnType<typeof setup>["from"]) =>
        f("users")
          .select("id, trainer_profiles!inner(display_name)")
          .eq("trainer_profiles.link_slug", "x"),
    ],
  ])("%s → 42501, violations에 남는다", async (_n, q) => {
    const { from, violations } = setup();
    const r = (await q(from)) as { data: unknown; error: { code: string } | null };
    expect(r.data).toBeNull();
    expect(r.error?.code).toBe("42501");
    expect(violations).toHaveLength(1);
  });
  it("link_slug 없는 컬럼·embed·필터는 그대로 읽힌다", async () => {
    const { from, violations } = setup();
    const r = (await from("trainer_profiles")
      .select("user_id, display_name, approval_status, is_pilot, users(status)")
      .eq("user_id", T1)
      .maybeSingle()) as { data: Record<string, unknown> | null; error: unknown };
    expect(r.error).toBeNull();
    expect(r.data).toMatchObject({ user_id: T1, approval_status: "approved", is_pilot: true });
    expect(r.data).not.toHaveProperty("link_slug");
    const r2 = (await from("users").select("id, trainer_profiles(display_name)").eq("id", T1)) as {
      error: unknown;
    };
    expect(r2.error).toBeNull();
    expect(violations).toEqual([]);
  });
});

describe("#148 대역: rpc find_trainer_by_link_slug·my_trainer_link_slug(linkRpc)", () => {
  const rpcFor = (tables: Tables, caller: string | null) => {
    const calls: { fn: string; args: unknown }[] = [];
    return {
      rpc: linkRpc({
        tables: () => tables,
        caller: () => caller,
        onCall: (c) => void calls.push(c),
      }),
      calls,
    };
  };
  it("approved·active slug → [{ user_id, is_pilot }] 한 줄(link_slug 없음)", async () => {
    const { rpc, calls } = rpcFor(world(), null);
    const r = (await rpc("find_trainer_by_link_slug", { slug: "abc123def456" })) as {
      data: unknown;
      error: unknown;
    };
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ user_id: T1, is_pilot: true }]);
    expect(calls).toEqual([{ fn: "find_trainer_by_link_slug", args: { slug: "abc123def456" } }]);
  });
  it.each([
    ["없음", "nosuch000000"],
    ["탈퇴", "withdrawn001"],
    ["pending", "pending00001"],
    ["대소문자", "ABC123DEF456"],
    ["일부", "abc123"],
    ["%", "%"],
    ["빈 글자", ""],
  ])("%s → []", async (_n, slug) => {
    const { rpc } = rpcFor(world(), null);
    const r = (await rpc("find_trainer_by_link_slug", { slug })) as {
      data: unknown;
      error: unknown;
    };
    expect(r).toMatchObject({ data: [], error: null });
  });
  it(".maybeSingle()은 한 줄이면 객체, 없으면 null", async () => {
    const { rpc } = rpcFor(world(), null);
    expect(
      (
        (await rpc("find_trainer_by_link_slug", { slug: "abc123def456" }).maybeSingle()) as {
          data: unknown;
        }
      ).data,
    ).toEqual({ user_id: T1, is_pilot: true });
    expect(
      (
        (await rpc("find_trainer_by_link_slug", { slug: "nosuch000000" }).maybeSingle()) as {
          data: unknown;
        }
      ).data,
    ).toBeNull();
  });
  it("인자 이름이 slug가 아니면 PGRST202(없는 함수 모양)", async () => {
    const { rpc } = rpcFor(world(), null);
    const r = (await rpc("find_trainer_by_link_slug", { link_slug: "abc123def456" })) as {
      error: { code: string };
    };
    expect(r.error.code).toBe("PGRST202");
  });
  it("my_trainer_link_slug: 트레이너 자기 slug, 학생은 null, anon은 42501", async () => {
    const t = world();
    expect(((await rpcFor(t, T3).rpc("my_trainer_link_slug")) as { data: unknown }).data).toBe(
      "pending00001",
    );
    expect(
      ((await rpcFor(t, S1).rpc("my_trainer_link_slug")) as { data: unknown }).data,
    ).toBeNull();
    expect(
      ((await rpcFor(t, null).rpc("my_trainer_link_slug")) as { error: { code: string } }).error
        .code,
    ).toBe("42501");
    expect(
      (
        (await rpcFor(t, T1).rpc("my_trainer_link_slug", { user_id: T3 })) as {
          error: { code: string };
        }
      ).error.code,
    ).toBe("PGRST202");
  });
  it("그 밖의 함수는 PGRST202", async () => {
    const { rpc } = rpcFor(world(), T1);
    expect(
      ((await rpc("trainer_link_slug_of", { user_id: T1 })) as { error: { code: string } }).error
        .code,
    ).toBe("PGRST202");
  });
});
