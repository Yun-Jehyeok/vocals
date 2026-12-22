// Apple 공식 흰 로고 파일(#163, docs/design.md 5장 "Apple 로고 파일"): Apple Design Resources의
// Sign in with Apple 로고(left-aligned, White, medium)를 높이 52/104/156px PNG로 내보낸
// apps/mobile/assets/apple-logo-white.png(@2x·@3x)를 쓴다. 너비는 @1x 파일의 너비(px) 그대로.
// 파일이 아직 없다(받는 곳이 막혀 PM 확인 중). 파일이 들어오면 아래처럼 바꾼다(직접 그린 로고는 쓰지 않는다):
//   export const APPLE_LOGO = { source: require("../../assets/apple-logo-white.png"), width: <@1x 너비> };
import type { ImageSourcePropType } from "react-native";

export const APPLE_LOGO: { source: ImageSourcePropType; width: number } | null = null;
