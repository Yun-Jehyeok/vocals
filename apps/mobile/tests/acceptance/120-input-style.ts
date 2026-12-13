// #120 [버그] Android에서 입력칸 안내 문구가 위로 붙어 잘림 — 판정 헬퍼(QA). 120-components·120-app 테스트가 함께 쓴다.
// 근거: 이슈 #120 완료 조건 1~3, docs/design.md 2.2(body 16/24)·TextField(상자 52, 여러 줄 최소 120).
//
// 렌더된 TextInput의 최종 스타일(StyleSheet.flatten)과 props만 보고 판정한다. 구현 방법을 하나로 정하지 않는다.
//   - 세로 정렬: style.textAlignVertical → style.verticalAlign(middle=center) → props.textAlignVertical 순서로 읽는다
//     (RN TextInput은 style 쪽을 먼저 쓴다).
//   - Android 한 줄: 세로 정렬 "center", includeFontPadding false, 그리고 lineHeight가 칸을 밀지 않는다 —
//     lineHeight가 없거나, 있으면 (a) 글자 크기 이상이고(글자가 잘리지 않는다) (b) 위·아래 padding이 숫자로 정해져 있고
//     (Android EditText 기본 padding에 맡기지 않는다) (c) lineHeight + 위·아래 padding + 위·아래 테두리 ≤ 칸 높이(minHeight/height).
//   - Android 여러 줄: 세로 정렬 "top", includeFontPadding false, 위 padding이 숫자로 정해져 있다(위쪽 여백 안에서 시작),
//     lineHeight가 있으면 글자 크기 이상.
//   - iOS: 테스트가 적어 둔 현재 값(글자·높이·padding·테두리)이 그대로다.
import type * as ReactNativeModule from "react-native";

type ReactNative = typeof ReactNativeModule;
export type InputNode = { type: unknown; props: Record<string, unknown> };
export type Style = Record<string, unknown>;

export function setPlatform(rn: ReactNative, os: "android" | "ios") {
  const platform = rn.Platform as unknown as Record<string, unknown>;
  platform.OS = os;
  platform.select = (spec: Record<string, unknown>) =>
    os in spec ? spec[os] : "native" in spec ? spec.native : spec.default;
}

export function flatStyle(rn: ReactNative, node: InputNode): Style {
  return (rn.StyleSheet.flatten(node.props.style as never) ?? {}) as Style;
}

export function verticalAlign(rn: ReactNative, node: InputNode): unknown {
  const s = flatStyle(rn, node);
  if (s.textAlignVertical !== undefined) return s.textAlignVertical;
  if (s.verticalAlign !== undefined) {
    const map: Record<string, string> = { middle: "center", top: "top", bottom: "bottom" };
    return map[String(s.verticalAlign)] ?? s.verticalAlign;
  }
  return node.props.textAlignVertical;
}

const num = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
export const padTop = (s: Style) => num(s.paddingTop ?? s.paddingVertical ?? s.padding);
export const padBottom = (s: Style) => num(s.paddingBottom ?? s.paddingVertical ?? s.padding);
const borderTop = (s: Style) => num(s.borderTopWidth ?? s.borderWidth) ?? 0;
const borderBottom = (s: Style) => num(s.borderBottomWidth ?? s.borderWidth) ?? 0;
const boxHeight = (s: Style) => num(s.height) ?? num(s.minHeight);

/** Android 한 줄 입력 판정. 어긋난 점을 글로 돌려준다(빈 배열이면 통과) */
export function androidSingleLineProblems(rn: ReactNative, node: InputNode): string[] {
  const s = flatStyle(rn, node);
  const out: string[] = [];
  const align = verticalAlign(rn, node);
  if (align !== "center") out.push(`textAlignVertical이 "center"가 아니다(${String(align)})`);
  if (s.includeFontPadding !== false)
    out.push(`includeFontPadding이 false가 아니다(${String(s.includeFontPadding)})`);
  const lh = num(s.lineHeight);
  if (lh !== undefined) {
    const fs = num(s.fontSize) ?? 14;
    if (lh < fs) out.push(`lineHeight ${lh} < fontSize ${fs}(글자가 잘린다)`);
    const pt = padTop(s);
    const pb = padBottom(s);
    if (pt === undefined || pb === undefined) {
      out.push(
        `lineHeight ${lh}가 있는데 위·아래 padding이 정해져 있지 않다(Android 기본 padding에 밀린다)`,
      );
    } else {
      const h = boxHeight(s);
      const need = lh + pt + pb + borderTop(s) + borderBottom(s);
      if (h === undefined || need > h)
        out.push(
          `lineHeight ${lh} + padding ${pt}/${pb} + 테두리 = ${need} > 칸 높이 ${String(h)}`,
        );
    }
  }
  return out;
}

/** Android 여러 줄 입력 판정 */
export function androidMultilineProblems(rn: ReactNative, node: InputNode): string[] {
  const s = flatStyle(rn, node);
  const out: string[] = [];
  const align = verticalAlign(rn, node);
  if (align !== "top") out.push(`textAlignVertical이 "top"이 아니다(${String(align)})`);
  if (s.includeFontPadding !== false)
    out.push(`includeFontPadding이 false가 아니다(${String(s.includeFontPadding)})`);
  const pt = padTop(s);
  if (pt === undefined) out.push("위 padding이 정해져 있지 않다(Android 기본 padding에 맡김)");
  const lh = num(s.lineHeight);
  const fs = num(s.fontSize) ?? 14;
  if (lh !== undefined && lh < fs) out.push(`lineHeight ${lh} < fontSize ${fs}(글자가 잘린다)`);
  return out;
}

/** iOS에서 비교할 키(현재 값이 그대로여야 하는 것) */
export const IOS_KEYS = [
  "fontSize",
  "lineHeight",
  "fontFamily",
  "fontWeight",
  "minHeight",
  "maxHeight",
  "height",
  "paddingTop",
  "paddingBottom",
  "paddingVertical",
  "paddingHorizontal",
  "padding",
  "borderWidth",
  "borderRadius",
] as const;

export function iosPick(rn: ReactNative, node: InputNode): Style {
  const s = flatStyle(rn, node);
  const out: Style = {};
  for (const k of IOS_KEYS) if (s[k] !== undefined) out[k] = s[k];
  return out;
}

/** design.md 2.2 body(16/24)를 쓰는 지금 입력칸의 공통 글자 값(iOS 기준값) */
export const BODY = { fontSize: 16, lineHeight: 24 } as const;
