// 가입 화면(C-04·C-05·T-01)과 승인 대기 화면(T-02·T-03)이 같이 쓰는 것(#79).
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useAccount } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import type { SignupBody } from "../../signup/api";
import { completeSignup } from "../../signup/api";
import { colors, spacing, typography } from "../../theme";

/** C-05 주소. 링크 진입(#81)은 ?entry=link&returnTo=<앱 안 경로>를 붙인다 */
export const SIGNUP_PROFILE_PATH = "/signup-profile";
/** T-01 주소 */
export const SIGNUP_TRAINER_PATH = "/signup-trainer";
/** T-03 주소 */
export const PROFILE_EDIT_PATH = "/profile-edit";

/** [로그아웃] text 버튼. 성공하면 로그인 상태가 바뀌어 C-02로 간다. 실패하면 안내 한 줄 */
export function SignOutButton({
  variant = "text",
  onBusyChange,
}: {
  variant?: "text" | "secondary";
  /** 로그아웃하는 중인지 알린다(#169 [탈퇴하기]를 그동안 막는다) */
  onBusyChange?: (busy: boolean) => void;
}) {
  const { signOut } = useAuth();
  const [signingOut, setSigningOutState] = useState(false);
  const [failed, setFailed] = useState(false);
  const setSigningOut = (value: boolean) => {
    setSigningOutState(value);
    onBusyChange?.(value);
  };
  const onSignOut = async () => {
    setSigningOut(true);
    setFailed(false);
    const ok = await signOut();
    if (!ok) {
      setSigningOut(false);
      setFailed(true);
    }
  };
  return (
    <View style={styles.signOut}>
      {failed ? (
        <Text accessibilityRole="alert" style={styles.signOutError}>
          로그아웃하지 못했어요. 다시 시도해 주세요.
        </Text>
      ) : null}
      <Button
        label="로그아웃"
        variant={variant}
        size="md"
        disabled={signingOut}
        onPress={() => void onSignOut()}
      />
    </View>
  );
}

/** 단계 caption(“트레이너 가입 1/2 · 프로필”) */
export function StepCaption({ text }: { text: string }) {
  return <Text style={styles.step}>{text}</Text>;
}

/**
 * 가입 함수(complete-signup)를 한 번 부르고, 성공하면 내 정보를 다시 읽어 로그인 뒤 갈 화면(B3)으로 간다.
 * 링크 진입이면 학생 화면이 열린 뒤 returnTo로 간다. 이미 가입한 계정(409)도 다시 읽어 그 화면으로 간다.
 */
export function useFinishSignup(returnTo: string | null) {
  const { client } = useAuth();
  const { account, reload } = useAccount();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);

  const finish = useCallback(
    async (body: SignupBody) => {
      if (!client || saving) return;
      setSaving(true);
      setFailed(false);
      const result = await completeSignup(client, body);
      if (result === "failed") {
        setSaving(false);
        setFailed(true);
        return;
      }
      setDone(true);
      reload();
    },
    [client, saving, reload],
  );

  useEffect(() => {
    if (!done || account.status === "loading" || account.status === "idle") return;
    const student =
      account.status === "ready" && (account.landing === "S-04" || account.landing === "S-05");
    if (returnTo && student) router.replace(returnTo as Href);
    else router.dismissTo("/");
  }, [done, account, returnTo, router]);

  return { finish, saving: saving || done, failed, done, clearFailed: () => setFailed(false) };
}

/**
 * 가입 화면을 열어도 되는가: 내 정보를 읽었고 users 행이 없을 때(C-04)만.
 * 가입을 마친 뒤(done)에는 다음 화면으로 가는 중이므로 막지 않는다.
 */
export function useSignupGate(done: boolean): "wait" | "open" | "leave" {
  const { account } = useAccount();
  if (done) return "open";
  if (account.status === "idle" || account.status === "loading") return "wait";
  if (account.status === "ready" && account.landing === "C-04") return "open";
  return "leave";
}

const styles = StyleSheet.create({
  signOut: { alignItems: "center", gap: spacing.space2 },
  signOutError: { ...typography.body, color: colors.dangerInk, textAlign: "center" },
  step: { ...typography.caption, color: colors.inkMuted },
});
