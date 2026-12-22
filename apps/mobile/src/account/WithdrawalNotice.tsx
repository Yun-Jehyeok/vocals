// C-02 “탈퇴했어요” 안내(#169, design C-02 “탈퇴했어요”, AUTH-07).
// C-08에서 탈퇴에 성공하면 이 기기에서 로그아웃하기 전에 켠다. C-02는 켜져 있으면 로그인 버튼 묶음 맨 위에 안내를 보이고,
// 로그인 버튼을 누르거나 C-02를 떠나면 끈다. 앱 메모리에만 두므로 앱을 다시 켜면 없다.
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useMemo, useState } from "react";

interface WithdrawalNoticeValue {
  shown: boolean;
  show: () => void;
  clear: () => void;
}

const WithdrawalNoticeContext = createContext<WithdrawalNoticeValue | null>(null);

export function WithdrawalNoticeProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const show = useCallback(() => setShown(true), []);
  const clear = useCallback(() => setShown(false), []);
  const value = useMemo(() => ({ shown, show, clear }), [shown, show, clear]);
  return (
    <WithdrawalNoticeContext.Provider value={value}>{children}</WithdrawalNoticeContext.Provider>
  );
}

export function useWithdrawalNotice(): WithdrawalNoticeValue {
  const value = useContext(WithdrawalNoticeContext);
  if (!value) throw new Error("WithdrawalNoticeProvider 안에서 써야 합니다");
  return value;
}
