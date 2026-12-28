// 웹 한 단(column) 폭(#194, docs/design.md 2.7 "웹·넓은 화면", 팀장 결정 T1).
// 웹에서는 모든 화면을 폭 min(창 폭, web-max-width)인 한 단 안에 그린다. iOS·Android는 창 폭 그대로.
// 한 단 폭은 창 폭과 web-max-width만으로 계산한다(껍데기 Context 없이도 같은 값, 194-web-video 계약).
import { Platform, useWindowDimensions } from "react-native";
import { sizes } from "../theme";

/** NFR-01 플랫폼별 한 단 폭: 웹은 min(창 폭, web-max-width), 네이티브는 창 폭 */
export function columnWidth(windowWidth: number, os: string = Platform.OS): number {
  return os === "web" ? Math.min(windowWidth, sizes.webMaxWidth) : windowWidth;
}

/** NFR-01 지금 창의 한 단 폭(창 크기가 바뀌면 다시 계산한다) */
export function useColumnWidth(): number {
  const { width } = useWindowDimensions();
  return columnWidth(width, Platform.OS);
}
