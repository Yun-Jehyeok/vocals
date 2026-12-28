// 트레이너 링크의 웹 주소(#193 팀장 결정 T7, TRN-02).
// - T-05: 앱 설정 값 EXPO_PUBLIC_WEB_URL이 있으면 `<값>/t/<link_slug>`(iOS·Android·웹 모두).
//   값이 비면 웹은 지금 연 주소(location.origin), 네이티브는 지금처럼 `vocals://t/<link_slug>`.
// - S-05: `vocals://t/<slug>`와 위 웹 주소의 `/t/<slug>`를 받는다(다른 주소는 링크 오류).
import { normalizeWebBase } from "@vocals/shared";
import { Platform } from "react-native";
import { readWebUrl } from "../config";

/** 트레이너 링크에 쓸 웹 주소. 없으면 null(vocals://) */
export function trainerLinkWebBase(): string | null {
  const configured = readWebUrl();
  if (configured) return configured;
  if (Platform.OS !== "web") return null;
  const origin = (globalThis as { location?: { origin?: unknown } }).location?.origin;
  return typeof origin === "string" ? normalizeWebBase(origin) : null;
}
