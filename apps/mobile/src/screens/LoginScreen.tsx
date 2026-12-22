// C-02 로그인(docs/design.md C-02 아트보드: 기본·로딩·오류). 카카오 버튼만(결정 3).
// 약관 두 낱말은 링크 모양. 주소 값(EXPO_PUBLIC_TERMS_URL·EXPO_PUBLIC_PRIVACY_URL, #182)이 있으면 그 주소를 C-07과 같은 방법으로
// 열고, 없으면 "준비 중" 안내(결정 4). 카카오 창을 닫으면 오류 없이 기본 상태(결정 8).
// 개발 모드 + EXPO_PUBLIC_DEV_EMAIL_LOGIN이면 약관 줄 아래에 테스트 전용 이메일 로그인 상자(#124, screens C-02).
// 탈퇴 성공으로 오면(#169) 로그인 버튼 묶음 맨 위에 “탈퇴했어요” 안내. 로그인 버튼을 누르거나 C-02를 떠나면 사라진다.
import { useEffect, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useWithdrawalNotice } from "../account/WithdrawalNotice";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { InlineAlert, TextField } from "../components/Form";
import { Icon } from "../components/Icon";
import { SocialLoginButton } from "../components/SocialLoginButton";
import { readDevEmailLogin, readPrivacyUrl, readTermsUrl } from "../config";
import { openDocument } from "../lib/openDocument";
import { colors, fontFamilies, radii, spacing, typography } from "../theme";

type Phase = "idle" | "loading" | "error";

const DEV_EMAIL_FAILURE = "이메일 로그인에 실패했어요. 이메일과 비밀번호를 확인해 주세요.";

function showPreparing(document: string) {
  Alert.alert("준비 중이에요", `${document} 문서는 준비 중이에요.`);
}

/** 약관 낱말: 주소가 있으면 그 주소를 열고(#182), 없으면 "준비 중" 안내 */
function openOrPreparing(document: string, url: string | null) {
  if (url) void openDocument(url);
  else showPreparing(document);
}

export function LoginScreen() {
  const { signInWithKakao, signInWithEmail } = useAuth();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>("idle");
  const [devOn] = useState(readDevEmailLogin);
  const [emailPhase, setEmailPhase] = useState<Phase>("idle");
  // 입력 칸 값은 이 화면 상태에만 둔다(로그·저장소·안내에 쓰지 않는다, #124 정한 것 6)
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // 상태 반영 전에 다시 눌러도 두 번 부르지 않는다(카카오·이메일 로그인이 서로 막는다)
  const busy = useRef(false);
  const anyLoading = phase === "loading" || emailPhase === "loading";
  const withdrawal = useWithdrawalNotice();
  const clearWithdrawal = withdrawal.clear;
  // C-02를 떠나면 “탈퇴했어요” 안내를 끈다
  useEffect(() => clearWithdrawal, [clearWithdrawal]);

  const onKakao = async () => {
    if (busy.current) return;
    busy.current = true;
    withdrawal.clear();
    setPhase("loading");
    setEmailPhase("idle");
    const result = await signInWithKakao();
    busy.current = false;
    // success면 로그인 상태가 바뀌어 이 화면이 내려간다
    setPhase(result === "error" ? "error" : "idle");
  };

  const canSubmitEmail = email.trim().length > 0 && password.length > 0 && !anyLoading;
  const onEmail = async () => {
    if (busy.current || email.trim().length === 0 || password.length === 0) return;
    busy.current = true;
    withdrawal.clear();
    setEmailPhase("loading");
    setPhase("idle");
    const result = await signInWithEmail(email, password);
    busy.current = false;
    // success면 로그인 상태가 바뀌어 이 화면이 내려간다. 실패하면 입력값은 그대로 둔다
    setEmailPhase(result === "error" ? "error" : "idle");
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 120, paddingBottom: insets.bottom + spacing.space6 },
      ]}
    >
      <View style={styles.block}>
        <Text accessibilityRole="header" style={styles.logo}>
          vocals
        </Text>
        <Text style={styles.intro}>{"숙제를 내고, 연습을 올리고,\n피드백을 받는 보컬 레슨"}</Text>
      </View>

      <View style={styles.block}>
        {withdrawal.shown ? <WithdrawnNote /> : null}
        {phase === "error" ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.alert}>
            <Icon name="alert-circle" color={colors.dangerInk} size={20} />
            <Text style={styles.alertText}>로그인하지 못했어요. 다시 시도해 주세요.</Text>
          </View>
        ) : null}
        <SocialLoginButton
          provider="kakao"
          loading={phase === "loading"}
          disabled={emailPhase === "loading"}
          onPress={onKakao}
        />
        <Text style={styles.terms}>
          시작하면{" "}
          <Text
            accessibilityRole="link"
            style={styles.link}
            onPress={() => openOrPreparing("이용약관", readTermsUrl())}
          >
            이용약관
          </Text>
          과{" "}
          <Text
            accessibilityRole="link"
            style={styles.link}
            onPress={() => openOrPreparing("개인정보 처리방침", readPrivacyUrl())}
          >
            개인정보 처리방침
          </Text>
          에 동의하게 돼요.
        </Text>
        {devOn ? (
          <View style={styles.devBox}>
            {emailPhase === "error" ? <InlineAlert text={DEV_EMAIL_FAILURE} roleOn="text" /> : null}
            <Text style={styles.devCaption}>테스트 전용 로그인(개발 모드)</Text>
            <TextField
              label="이메일"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextField
              label="비밀번호"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Button
              label={emailPhase === "loading" ? "로그인하는 중" : "이메일로 로그인"}
              variant="secondary"
              size="md"
              disabled={!canSubmitEmail}
              busy={emailPhase === "loading"}
              onPress={onEmail}
            />
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

/** C-02 “탈퇴했어요”(#169): InfoNote 변형, primary-soft + check-circle 20, 앞 낱말만 굵게, role status */
function WithdrawnNote() {
  return (
    <View accessibilityLiveRegion="polite" style={styles.withdrawn}>
      <Icon name="check-circle" size={20} color={colors.primaryPressed} />
      <Text role="status" style={styles.withdrawnText}>
        <Text style={styles.withdrawnStrong}>탈퇴했어요.</Text> 이 기기에서도 로그아웃했어요.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  withdrawn: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space2,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  withdrawnText: { ...typography.body, color: colors.primaryPressed, flex: 1 },
  withdrawnStrong: { fontFamily: fontFamilies.bold, fontWeight: "700" },
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { flexGrow: 1, justifyContent: "space-between", gap: spacing.space8 },
  block: { gap: spacing.space3, paddingHorizontal: spacing.screenX },
  // 글자 로고(로고 파일이 없어 글자로, C-02 아트보드 48/52 굵게)
  logo: {
    fontFamily: fontFamilies.bold,
    fontSize: 48,
    lineHeight: 52,
    fontWeight: "700",
    letterSpacing: -0.96,
    color: colors.ink,
  },
  intro: {
    fontFamily: fontFamilies.medium,
    fontSize: typography.title2.fontSize,
    lineHeight: typography.title2.lineHeight,
    fontWeight: "500",
    color: colors.inkMuted,
  },
  alert: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space2,
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  alertText: { ...typography.body, color: colors.dangerInk, flex: 1 },
  terms: {
    ...typography.caption,
    color: colors.inkMuted,
    textAlign: "center",
    marginTop: spacing.space1,
  },
  link: { color: colors.ink, textDecorationLine: "underline" },
  // 테스트 전용 로그인 상자(screens C-02 #124): surface-sunken, 모서리 10, 여백 16, 사이 12
  devBox: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    padding: spacing.space4,
    gap: spacing.space3,
  },
  devCaption: { ...typography.caption, color: colors.inkMuted },
});
