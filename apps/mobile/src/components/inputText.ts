// 입력칸 글자 자리 보정(#120, NFR-01). docs/design.md 2.2 body(16/24)를 쓰는 TextInput style 배열 맨 뒤에 둔다.
//
// Android EditText는 글꼴 위·아래 여백(includeFontPadding)과 기본 세로 정렬·기본 padding 때문에 body의 lineHeight 24가
// 한 줄 칸(52)에서 안내 문구를 위로 밀거나 자른다. 보정 값은 iOS에서 모양을 바꾸지 않는 것만 쓴다:
//   - includeFontPadding·textAlignVertical은 Android 전용 속성이라 iOS는 읽지 않는다.
//   - 한 줄의 위·아래 padding 0은 iOS 한 줄 TextInput의 기본값과 같다(iOS 칸 높이 그대로).
// 그래서 Platform으로 나누지 않는다(Platform.OS를 읽지 않으니 모듈을 읽는 때와도 상관없다).
//   - 한 줄: 세로 가운데, 글꼴 여백 끔, 위·아래 padding 0 → lineHeight 24 + 테두리 ≤ 칸 52, 가운데에 놓인다.
//   - 여러 줄: 위 정렬, 글꼴 여백 끔. 위·아래 padding은 각 칸의 paddingVertical 12(space-3)를 그대로 쓴다
//     (Android 기본 padding에 맡기지 않는다. 여러 줄 칸은 모두 paddingVertical을 숫자로 갖고 있다).
import { StyleSheet } from "react-native";

export const inputText = StyleSheet.create({
  singleLine: {
    textAlignVertical: "center",
    includeFontPadding: false,
    paddingTop: 0,
    paddingBottom: 0,
  },
  multiline: {
    textAlignVertical: "top",
    includeFontPadding: false,
  },
});

/** TextInput style 배열 맨 뒤에 넣는 글자 자리 보정 */
export function inputTextStyle(multiline: boolean) {
  return multiline ? inputText.multiline : inputText.singleLine;
}
