// [로그아웃] — S-19·T-23이 같이 쓴다(#134, AUTH-07·NOTI-01, design S-19·T-23 #134, 5장 로그아웃 흐름).
// [로그아웃] → 기기 알림창 “로그아웃할까요?” [취소]·[로그아웃] → 확인하면 기존 AuthProvider.signOut 한 번
// (푸시 토큰 해제 뒤 이 기기 세션만). 끝날 때까지 버튼은 busy·disabled이고, 진행 중 표시(ref)로도 다시 띄우지 않는다
// (빠른 연타가 상태 반영 전에 들어올 수 있다). 성공하면 로그인 상태가 바뀌어 역할 화면 틀이 첫 화면 분기(C-02)로 바꿔 넣는다.
// 실패하면 버튼을 되돌리고 바로 위에 InlineAlert. 안내는 다시 확인 창 [로그아웃]을 누르는 순간 사라진다.
import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { InlineAlert } from "../../components/Form";
import { spacing } from "../../theme";
import { FadeIn } from "./FadeIn";

export const LOGOUT_LABEL = "로그아웃";
export const LOGOUT_CONFIRM_TITLE = "로그아웃할까요?";
export const LOGOUT_FAILED = "로그아웃하지 못했어요. 다시 시도해 주세요.";

export function LogoutButton({
  onBusyChange,
}: {
  /** 로그아웃하는 중인지 알린다(#169 [탈퇴하기]를 그동안 막는다) */
  onBusyChange?: (busy: boolean) => void;
} = {}) {
  const { signOut } = useAuth();
  const [busy, setBusyState] = useState(false);
  const setBusy = (value: boolean) => {
    setBusyState(value);
    onBusyChange?.(value);
  };
  const [failed, setFailed] = useState(false);
  /** 확인 창을 띄운 뒤부터 로그아웃이 끝날 때까지 true */
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    let ok: boolean;
    try {
      ok = await signOut();
    } catch {
      ok = false;
    }
    // 성공하면 이 화면은 곧 사라진다(첫 화면 분기가 C-02로 바꿔 넣는다)
    if (ok || !mounted.current) return;
    inFlight.current = false;
    setBusy(false);
    setFailed(true);
  };

  const onPress = () => {
    if (inFlight.current) return;
    Alert.alert(LOGOUT_CONFIRM_TITLE, undefined, [
      { text: "취소", style: "cancel" },
      { text: LOGOUT_LABEL, onPress: () => void run() },
    ]);
  };

  return (
    <View style={styles.root}>
      {failed ? (
        <FadeIn>
          <InlineAlert text={LOGOUT_FAILED} />
        </FadeIn>
      ) : null}
      <Button
        label={LOGOUT_LABEL}
        variant="secondary"
        size="md"
        icon="log-out"
        busy={busy}
        onPress={onPress}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.space3 },
});
