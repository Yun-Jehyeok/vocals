// C-04 역할 선택(AUTH-02, docs/design.md C-04, 팀장 결정 2026-12-10 (1)). users 행이 없는 로그인 사용자의 첫 화면.
// 앱바 “가입”(뒤로 가기 없음) → “어떻게 시작할까요?” → ChoiceCard “학생” / “트레이너로 가입 신청” → [로그아웃] → 하단 [다음].
// 저장하지 않는다(고른 역할은 앱 메모리에만, 가입 함수는 마지막 단계에서 한 번 부른다).
import type { SignupRole } from "@vocals/shared";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { BottomActions, ChoiceCard } from "../../components/Form";
import { useSignupDraft } from "../../signup/SignupDraft";
import { colors, spacing, typography } from "../../theme";
import { SignOutButton, SIGNUP_PROFILE_PATH } from "./common";

const ROLES: { role: SignupRole; title: string; description: string; icon: "music" | "users" }[] = [
  { role: "student", title: "학생", description: "트레이너를 찾고 레슨을 들어요.", icon: "music" },
  {
    role: "trainer",
    title: "트레이너로 가입 신청",
    description: "운영자가 확인한 뒤 레슨을 열 수 있어요.",
    icon: "users",
  },
];

export function RoleSelectScreen() {
  const router = useRouter();
  const { draft, update } = useSignupDraft();
  return (
    <View style={styles.screen}>
      <AppBar title="가입" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          어떻게 시작할까요?
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="역할" style={styles.choices}>
          {ROLES.map((r) => (
            <ChoiceCard
              key={r.role}
              icon={r.icon}
              title={r.title}
              description={r.description}
              selected={draft.role === r.role}
              onPress={() => update({ role: r.role })}
            />
          ))}
        </View>
        <View style={styles.signOut}>
          <SignOutButton />
        </View>
      </ScrollView>
      <BottomActions>
        <Button
          label="다음"
          disabled={draft.role === null}
          onPress={() => router.push(SIGNUP_PROFILE_PATH)}
        />
      </BottomActions>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: {
    flexGrow: 1,
    gap: spacing.space6,
    paddingTop: spacing.space6,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space8,
  },
  title: { ...typography.title1, color: colors.ink },
  choices: { gap: spacing.space3 },
  signOut: { marginTop: "auto", alignItems: "center" },
});
