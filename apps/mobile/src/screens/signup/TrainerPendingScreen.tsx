// T-02 승인 대기 홈 · 거절 상태(AUTH-05, docs/design.md T-02, 팀장 결정 2026-12-10 (5)). 탭바·뒤로 가기 없음, 앱바 “vocals”.
// pending: “가입 신청을 받았어요” → 단계 카드(가입 신청 ✓ → 운영자 확인 중 → 프로필 링크 열림) → “내 프로필” 카드
//   → [로그아웃] [탈퇴하기](#169, 한 줄) → 하단 [프로필 편집](→ T-03). 상품(T-04) 진입은 없다(#79 범위).
// rejected: “가입 신청이 승인되지 않았어요” + 문의처 이메일(EXPO_PUBLIC_SUPPORT_EMAIL 값 그대로) + 하단 [로그아웃]·[탈퇴하기](#169).
// 프로필 편집·다시 신청 없음. [탈퇴하기]는 C-08을 열고, 로그아웃하는 중에는 disabled.
import { formatSeoulMonthDay } from "@vocals/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTrainerApplicant } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { BottomActions } from "../../components/Form";
import type { IconName } from "../../components/Icon";
import { Icon } from "../../components/Icon";
import { Card, SectionError } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { StatusBadge } from "../../components/StatusBadge";
import { readSupportEmail } from "../../config";
import { loadApplicantCard } from "../../data/trainerProfile";
import { initials } from "../../lib/format";
import { useLoader } from "../../lib/useLoader";
import { colors, radii, spacing, typography } from "../../theme";
import { WithdrawEntryButton } from "../me/WithdrawEntryButton";
import { PROFILE_EDIT_PATH, SignOutButton } from "./common";

export function TrainerPendingScreen() {
  const applicant = useTrainerApplicant();
  if (!applicant) return null;
  return applicant.approval === "rejected" ? <RejectedView /> : <PendingView />;
}

function PendingView() {
  const applicant = useTrainerApplicant();
  const { client } = useAuth();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const userId = applicant?.me.id ?? null;
  const card = useLoader(
    async () => {
      if (!client || !userId) throw new Error("no client");
      return loadApplicantCard(client, userId);
    },
    `${Boolean(client)}:${userId}`,
  );
  // T-03에서 저장하고 돌아오면 카드를 다시 읽는다
  const { refresh } = card;
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void refresh();
    }, [refresh]),
  );
  if (!applicant) return null;

  const name = card.state.status === "ready" ? card.state.data.name : (applicant.name ?? null);
  const meta =
    card.state.status === "ready"
      ? [card.state.data.region, card.state.data.genres.join(", ")].filter(Boolean).join(" · ")
      : "";

  return (
    <View style={styles.screenSunken}>
      <AppBar title="vocals" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          가입 신청을 받았어요
        </Text>
        <Card style={styles.steps}>
          <Step
            icon="check"
            tone="success"
            title="가입 신청"
            description={
              applicant.appliedAt
                ? `${formatSeoulMonthDay(applicant.appliedAt)}에 신청했어요.`
                : "신청했어요."
            }
            line
          />
          <Step
            icon="clock"
            tone="warning"
            title="운영자 확인"
            badge="운영자 확인 중"
            description="확인이 끝나면 앱을 열 때 결과가 보여요."
            line
          />
          <Step
            icon="link"
            tone="neutral"
            title="프로필 링크 열림"
            muted
            description="승인되면 프로필 링크가 열려요."
          />
        </Card>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            내 프로필
          </Text>
          {card.state.status === "error" ? (
            <SectionError onRetry={card.reload} />
          ) : (
            <Card style={styles.profileCard}>
              {name ? (
                <Avatar
                  imageUrl={applicant.me.profile_image_url}
                  text={initials(name, "end")}
                  size={56}
                />
              ) : (
                <View style={styles.emptyAvatar}>
                  <Icon name="user" size={28} color={colors.inkMuted} />
                </View>
              )}
              <View style={styles.profileText}>
                <Text style={name ? styles.profileName : styles.profileNameEmpty}>
                  {name ?? "아직 이름이 없어요"}
                </Text>
                <Text style={styles.caption}>
                  {name ? meta : "이름·사진·지역·소개를 채워 두세요."}
                </Text>
              </View>
            </Card>
          )}
          <Text style={styles.caption}>
            승인 전에도 프로필을 고칠 수 있어요. 학생에게는 승인된 뒤에 보여요.
          </Text>
        </View>
        <View style={styles.signOut}>
          <SignOutButton onBusyChange={setSigningOut} />
          <WithdrawEntryButton variant="inline" disabled={signingOut} />
        </View>
      </ScrollView>
      <BottomActions>
        <Button label="프로필 편집" onPress={() => router.push(PROFILE_EDIT_PATH)} />
      </BottomActions>
    </View>
  );
}

const STEP_TONES = {
  success: { background: colors.successSoft, ink: colors.successInk },
  warning: { background: colors.warningSoft, ink: colors.warningInk },
  neutral: { background: colors.neutralSoft, ink: colors.inkMuted },
} as const;

function Step({
  icon,
  tone,
  title,
  badge,
  description,
  muted = false,
  line = false,
}: {
  icon: IconName;
  tone: keyof typeof STEP_TONES;
  title: string;
  badge?: string;
  description: string;
  muted?: boolean;
  line?: boolean;
}) {
  const t = STEP_TONES[tone];
  return (
    <View style={[styles.step, line && styles.stepWithLine]}>
      {line ? <View style={styles.stepLine} /> : null}
      <View style={[styles.stepIcon, { backgroundColor: t.background }]}>
        <Icon name={icon} size={20} color={t.ink} />
      </View>
      <View style={styles.stepText}>
        <Text style={[styles.stepTitle, muted && styles.mutedText]}>{title}</Text>
        {badge ? <StatusBadge label={badge} tone="warning" /> : null}
        <Text style={styles.caption}>{description}</Text>
      </View>
    </View>
  );
}

function RejectedView() {
  const email = readSupportEmail();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <View style={styles.screen}>
      <AppBar title="vocals" />
      <ScrollView contentContainerStyle={styles.rejected}>
        <View style={styles.rejectedIcon}>
          <Icon name="x-circle" color={colors.inkMuted} />
        </View>
        <Text accessibilityRole="header" style={styles.rejectedTitle}>
          가입 신청이 승인되지 않았어요
        </Text>
        <Text style={styles.rejectedText}>궁금한 점은 아래 이메일로 문의해 주세요.</Text>
        {email ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${email}로 메일 보내기`}
            onPress={() => void Linking.openURL(`mailto:${email}`).catch(() => undefined)}
            style={({ pressed }) => [styles.mail, pressed && styles.pressed]}
          >
            <Icon name="mail" size={20} color={colors.ink} />
            <Text style={styles.mailText}>{email}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <BottomActions>
        <View style={styles.rejectedActions}>
          <SignOutButton variant="secondary" onBusyChange={setSigningOut} />
          <WithdrawEntryButton disabled={signingOut} />
        </View>
      </BottomActions>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  screenSunken: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: {
    flexGrow: 1,
    gap: spacing.space6,
    paddingTop: spacing.space6,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space8,
  },
  title: { ...typography.title1, color: colors.ink },
  steps: { gap: 0 },
  step: { flexDirection: "row", gap: spacing.space3 },
  stepWithLine: { paddingBottom: 20 },
  stepLine: {
    position: "absolute",
    left: 19,
    top: 44,
    bottom: -4,
    width: 2,
    backgroundColor: colors.line,
  },
  stepIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.radiusFull,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { flex: 1, gap: spacing.space1, paddingTop: spacing.space2, alignItems: "flex-start" },
  stepTitle: { ...typography.bodyStrong, color: colors.ink },
  mutedText: { color: colors.inkMuted },
  section: { gap: spacing.space3 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  profileCard: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  emptyAvatar: {
    width: 56,
    height: 56,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  profileText: { flex: 1, gap: 2 },
  profileName: { ...typography.bodyStrong, color: colors.ink },
  profileNameEmpty: { ...typography.bodyStrong, color: colors.inkMuted },
  caption: { ...typography.caption, color: colors.inkMuted },
  signOut: {
    marginTop: "auto",
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "flex-start",
    gap: spacing.space2,
  },
  rejectedActions: { gap: spacing.space2 },
  rejected: {
    alignItems: "center",
    gap: spacing.space3,
    paddingTop: 96,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space6,
  },
  rejectedIcon: {
    width: 64,
    height: 64,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  rejectedTitle: { ...typography.title2, color: colors.ink, textAlign: "center" },
  rejectedText: { ...typography.body, color: colors.inkMuted, textAlign: "center" },
  mail: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    minHeight: 48,
    paddingHorizontal: spacing.space4,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
  },
  mailText: { ...typography.bodyStrong, color: colors.ink },
  pressed: { opacity: 0.85 },
});
