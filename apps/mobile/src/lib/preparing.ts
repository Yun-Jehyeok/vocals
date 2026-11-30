// 이번 범위 밖 화면으로 가는 버튼·줄(이슈 #63 "만들지 않는 것"): 모양은 디자인대로 두고 누르면 안내만 띄운다.
// 다른 화면으로 가지 않고 데이터도 쓰지 않는다(#56 약관 링크와 같은 취지, 2026-11-23 결정).
// 안내는 화면 아래 짧은 알림(NoticeHost)으로 보이고 스크린 리더에도 읽힌다.

type Listener = (text: string) => void;
const listeners = new Set<Listener>();

/** 알림을 띄운다. NoticeHost가 그린다 */
export function showNotice(text: string) {
  for (const listener of [...listeners]) listener(text);
}

export function subscribeNotice(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** what: "결제 화면" → "결제 화면은 준비 중이에요." */
export function showPreparing(what: string) {
  showNotice(`${what}${hasFinalConsonant(what) ? "은" : "는"} 준비 중이에요.`);
}

function hasFinalConsonant(word: string): boolean {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return false;
  return (last - 0xac00) % 28 !== 0;
}
