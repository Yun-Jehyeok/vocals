import { describe, expect, it } from "vitest";
import type { ListedProduct, TrainerForSort } from "./marketplace.ts";
import {
  PRICE_BANDS,
  TRAINER_SORTS,
  cheapestPerSessionPrice,
  displayWon,
  matchesPriceBand,
  perSessionPrice,
  sortTrainers,
  visibleReviewCount,
} from "./marketplace.ts";

const regular = (price: number, count: number, active = true): ListedProduct => ({
  ticket_type: "regular",
  price,
  session_count: count,
  active,
});
const single = (price: number, active = true): ListedProduct => ({
  ticket_type: "single",
  price,
  session_count: 1,
  active,
});
const band = (key: string) =>
  PRICE_BANDS.find((b) => b.key === key) as (typeof PRICE_BANDS)[number];

describe("perSessionPrice·cheapestPerSessionPrice (MKT-02)", () => {
  it("MKT-02 정기권은 나눈 정확한 값, 일회권은 가격", () => {
    expect(perSessionPrice(regular(240_000, 4))).toBe(60_000);
    expect(perSessionPrice(regular(100_000, 3))).toBeCloseTo(33_333.333, 2);
    expect(perSessionPrice(single(65_000))).toBe(65_000);
  });
  it("MKT-02 판매 중 상품만 보고, 없으면 null", () => {
    expect(cheapestPerSessionPrice([single(10_000, false), regular(320_000, 8)])).toBe(40_000);
    expect(cheapestPerSessionPrice([single(10_000, false)])).toBeNull();
  });
  it("MKT-02 표시는 원 미만 버림(2026-11-30 결정 6)", () => {
    expect(displayWon(200_000 / 7)).toBe(28_571);
    expect(displayWon(50_000)).toBe(50_000);
  });
});

describe("matchesPriceBand (MKT-02)", () => {
  it("MKT-02 경계는 아래 포함·위 미포함", () => {
    expect(matchesPriceBand(30_000, band("under_30000"))).toBe(false);
    expect(matchesPriceBand(30_000, band("30000_50000"))).toBe(true);
    expect(matchesPriceBand(69_999.5, band("50000_70000"))).toBe(true);
    expect(matchesPriceBand(70_000, band("70000_over"))).toBe(true);
  });
  it("MKT-02 값 없음은 전체에서만", () => {
    expect(matchesPriceBand(null, band("all"))).toBe(true);
    expect(matchesPriceBand(null, band("under_30000"))).toBe(false);
  });
});

describe("sortTrainers (MKT-04)", () => {
  const t = (
    id: string,
    approved: string | null,
    products: ListedProduct[],
    hidden: boolean[],
  ): TrainerForSort => ({
    user_id: id,
    approved_at: approved,
    lesson_products: products,
    reviews: hidden.map((h) => ({ hidden: h })),
  });
  const list = [
    t("a", "2026-11-01T00:00:00Z", [single(50_000)], [false, true, true]),
    t("b", "2026-11-02T00:00:00Z", [], [false]),
    t("c", null, [single(40_000)], []),
  ];
  const ids = (key: string) =>
    sortTrainers(
      list,
      TRAINER_SORTS.find((s) => s.key === key) as (typeof TRAINER_SORTS)[number],
    ).map((x) => x.user_id);

  it("MKT-04 후기 수는 가리지 않은 후기만", () => {
    expect(visibleReviewCount(list[0]?.reviews ?? [])).toBe(1);
  });
  it("MKT-04 후기 많은 순 동률은 최근 가입순, approved_at 없음은 가장 오래된 것으로 본다", () => {
    expect(ids("review_count")).toEqual(["b", "a", "c"]);
  });
  it("MKT-04 가격 낮은 순은 값 없음이 맨 뒤", () => {
    expect(ids("price")).toEqual(["c", "a", "b"]);
  });
  it("MKT-04 최근 가입순", () => {
    expect(ids("recent")).toEqual(["b", "a", "c"]);
  });
});
