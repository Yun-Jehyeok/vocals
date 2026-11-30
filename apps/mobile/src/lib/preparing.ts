// 이번 범위 밖 화면으로 가는 버튼·줄(이슈 #63 "만들지 않는 것"): 모양은 디자인대로 두고 누르면 안내만 띄운다.
// 다른 화면으로 가지 않고 데이터도 쓰지 않는다(#56 약관 링크와 같은 방식, 2026-11-23 결정).
import { Alert } from "react-native";

/** what: "결제 화면" → "결제 화면은 준비 중이에요." */
export function showPreparing(what: string) {
  Alert.alert("준비 중이에요", `${what}${hasFinalConsonant(what) ? "은" : "는"} 준비 중이에요.`);
}

function hasFinalConsonant(word: string): boolean {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return false;
  return (last - 0xac00) % 28 !== 0;
}
