// C-08 탈퇴 확인 (#169, AUTH-07, AUTH-08, HW-14, CHAT-04, design C-08).
// S-19·T-23의 [탈퇴하기]와 승인 전·거절 트레이너 T-02의 [탈퇴하기]에서 쌓이는 화면으로 연다. 탭바 없음, 바탕 surface-sunken.
// 안내: 삭제 예정일(오늘 Asia/Seoul 기준 보관 기간 뒤, @vocals/shared withdrawalPurgeAfter) · 지우는 것 · 남는 것 · 수강권.
// 보관 기간 글자는 공유 상수 WITHDRAWAL_RETENTION_MONTHS에서 만든다(#169 P1이 바뀌면 그 상수만 바꾼다).
// [탈퇴하기](danger) 한 번으로 delete-account를 부른다(C-08 자체가 확인, 별도 확인 창 없음).
// - 누르는 동안: 버튼 busy·disabled, [취소]·앱바 뒤로 가기·기기 뒤로 가기·스와이프도 막는다.
// - 성공: “탈퇴했어요” 안내를 켜고 이 기기에서 로그아웃(AuthProvider.signOut)한 뒤 첫 화면(C-02)으로 돌아간다.
// - 실패(오류 응답·네트워크 오류): 화면에 남고 InlineAlert “탈퇴하지 못했어요. 다시 시도해 주세요.”, 다시 누를 수 있다.
// 애플로 로그인한 계정의 애플 확인 창(완료 조건 14)은 #163 뒤에 더한다.
import {
  formatSeoulFullDate,
  WITHDRAWAL_RETENTION_MONTHS,
  withdrawalPurgeAfter,
} from "@vocals/shared";
import { Redirect, Stack, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAccount } from "../account/AccountProvider";
import { useWithdrawalNotice } from "../account/WithdrawalNotice";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { BottomActions, InlineAlert } from "../components/Form";
import type { IconName } from "../components/Icon";
import { Icon } from "../components/Icon";
import { Card } from "../components/Layout";
import { deleteAccount } from "../data/account";
import { colors, radii, spacing, typography, withWeight } from "../theme";

/** C-08 주소 */
export const WITHDRAW_PATH = "/withdraw";
export const WITHDRAW_LABEL = "탈퇴하기";
export const WITHDRAW_FAILED = "탈퇴하지 못했어요. 다시 시도해 주세요.";

/** C-08을 열 수 있는 로그인 뒤 갈 화면(학생·승인·정지·승인 전·거절 트레이너) */
const OPEN_LANDINGS = new Set(["S-04", "S-05", "T-06", "T-02", "T-02-rejected"]);

type Phase = "idle" | "withdrawing" | "failed" | "done";

export function WithdrawScreen() {
  const { state: auth, client, signOut } = useAuth();
  const { account, reload } = useAccount();
  const notice = useWithdrawalNotice();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  // 상태 반영 전에 다시 눌러도 두 번 부르지 않는다
  const inFlight = useRef(false);
  // 화면을 연 날 기준 삭제 예정일(탈퇴하는 날 기준, design C-08)
  const purgeDate = useMemo(() => formatSeoulFullDate(withdrawalPurgeAfter(new Date())), []);
  const busy = phase === "withdrawing" || phase === "done";

  // 기기 뒤로 가기(Android): 탈퇴하는 중에는 막는다
  useEffect(() => {
    if (!busy) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [busy]);

  const me = account.status === "ready" ? account.me : null;
  const open =
    auth.status === "signedIn" &&
    account.status === "ready" &&
    me !== null &&
    me.status === "active" &&
    OPEN_LANDINGS.has(account.landing);

  // 탈퇴한 뒤 로그아웃하는 동안은 이 화면을 비워 두고, 끝나면 첫 화면으로 돌아간다
  if (phase === "done") return <View style={styles.screen} />;
  if (!open || me === null) {
    if (account.status === "loading" && auth.status === "signedIn")
      return <View style={styles.screen} />;
    return <Redirect href="/" />;
  }

  const trainer = me.role === "trainer";

  const back = () => {
    if (inFlight.current) return;
    if (router.canGoBack()) router.back();
    else router.dismissTo("/");
  };

  const onWithdraw = async () => {
    if (inFlight.current || !client) return;
    inFlight.current = true;
    setPhase("withdrawing");
    const result = await deleteAccount(client);
    if (result === "failed") {
      inFlight.current = false;
      setPhase("failed");
      return;
    }
    setPhase("done");
    notice.show();
    const signedOut = await signOut();
    if (!signedOut) {
      // 서버에서는 탈퇴했다. 이 기기 로그아웃만 실패했으면 내 정보를 다시 읽어 "탈퇴한 계정이에요"로 간다
      notice.clear();
      reload();
    }
    if (router.canDismiss()) router.dismissAll();
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ gestureEnabled: !busy }} />
      <AppBar title="탈퇴" onBack={back} backDisabled={busy} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <Text accessibilityRole="header" style={styles.title}>
            탈퇴하기 전에 확인해 주세요
          </Text>
          <Text style={styles.muted}>
            탈퇴하면 되돌릴 수 없고, 같은 계정으로 다시 가입할 수 없어요.
          </Text>
        </View>

        <View accessible accessibilityLabel={`삭제 예정일, ${purgeDate}`} style={styles.purgeBox}>
          <View style={styles.purgeHead}>
            <Icon name="calendar" size={16} color={colors.warningInk} />
            <Text style={styles.purgeLabel}>삭제 예정일</Text>
          </View>
          <Text style={styles.purgeDate}>{purgeDate}</Text>
          <Text style={styles.purgeText}>
            탈퇴한 날부터 {WITHDRAWAL_RETENTION_MONTHS}개월 동안 보관한 뒤 지워요.
          </Text>
        </View>

        <InfoCard
          title="삭제일에 지우는 것"
          rows={[
            { icon: "user", text: "계정 정보" },
            { icon: "image", text: "닉네임과 프로필 사진" },
            { icon: "video", text: "올린 영상 모두", caption: "프로필·예시·연습 영상" },
          ]}
        />
        <InfoCard
          title="삭제일까지 남는 것"
          rows={[
            {
              icon: "message-circle",
              text: "채팅 메시지와 후기",
              caption: "삭제일까지 ‘탈퇴한 사용자’로 보이고, 삭제일에 지워요.",
            },
            {
              icon: "file-text",
              text: "결제·정산 기록",
              caption: "법으로 정한 기간 동안 보관해요.",
            },
          ]}
        />
        <InfoCard
          title="수강권"
          rows={[
            {
              icon: "credit-card",
              text: trainer
                ? "내 학생들의 끝나지 않은 수강권이 탈퇴하는 날 모두 끝나요."
                : "끝나지 않은 수강권은 탈퇴하는 날 끝나요.",
              caption: "예정된 레슨은 취소되고, 지난 레슨·출결 기록은 그대로예요.",
            },
          ]}
        />
      </ScrollView>
      <BottomActions>
        <View style={styles.actions}>
          {phase === "failed" ? <InlineAlert text={WITHDRAW_FAILED} /> : null}
          <Button
            label={WITHDRAW_LABEL}
            variant="danger"
            busy={busy}
            onPress={() => void onWithdraw()}
          />
          <Button label="취소" variant="text" size="md" disabled={busy} onPress={back} />
        </View>
      </BottomActions>
    </View>
  );
}

// Feather 세트에 ticket·receipt가 없어 수강권은 credit-card, 결제·정산은 file-text를 쓴다(S-19와 같다)
function InfoCard({
  title,
  rows,
}: {
  title: string;
  rows: { icon: IconName; text: string; caption?: string }[];
}) {
  return (
    <Card style={styles.card}>
      <Text accessibilityRole="header" style={styles.cardTitle}>
        {title}
      </Text>
      {rows.map((row) => (
        <View key={row.text} style={styles.row}>
          <Icon name={row.icon} size={20} color={colors.inkMuted} />
          <View style={styles.rowText}>
            <Text style={styles.body}>{row.text}</Text>
            {row.caption ? <Text style={styles.caption}>{row.caption}</Text> : null}
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: {
    gap: spacing.space6,
    paddingTop: spacing.space6,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space8,
  },
  intro: { gap: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  muted: { ...typography.body, color: colors.inkMuted },
  purgeBox: {
    backgroundColor: colors.warningSoft,
    borderRadius: radii.radiusLg,
    padding: spacing.space4,
    gap: spacing.space1,
  },
  purgeHead: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  purgeLabel: { ...withWeight(typography.caption, "500"), color: colors.warningInk },
  purgeDate: { ...typography.title2, color: colors.ink },
  purgeText: { ...typography.body, color: colors.warningInk },
  card: { gap: spacing.space3 },
  cardTitle: { ...typography.bodyStrong, color: colors.ink },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.space3 },
  rowText: { flex: 1, gap: 2 },
  body: { ...typography.body, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  actions: { gap: spacing.space2 },
});
