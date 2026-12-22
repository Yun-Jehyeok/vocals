// S-07 수강권 상세(학생, #180, PAY-03, PAY-05, ATT-05, SCH-01, 결정 T3, P1 A, design S-07).
// 앱바 [뒤로 가기] + “수강권”, 탭바·하단 고정 버튼 없음(읽기만: [재결제]·[환불 요청] 없음, 결제 금액 없음).
// 머리(상태 배지 → 수강권 이름 → 트레이너) → InfoRow 카드(트레이너 / 남은 횟수 / 유효기간 / [종료 이유])
// → [새 수강권 안내(P1 A)] → 고정 일정(끝나지 않은 수강권만: 지금 + 예정된 변경, 일정 대기면 안내 글)
// → 출결 내역(이 수강권 회차, 예정 회차 포함, 최근 순, 줄 → S-11).
// 다른 학생의 수강권·없는 id는 “볼 수 없는 수강권이에요”. 돌아올 때마다(포커스) 다시 읽는다.
import type { TicketEndReason } from "@vocals/shared";
import { formatSeoulDate, ticketHistoryStatus } from "@vocals/shared";
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useStudent } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { InfoRow } from "../../components/InfoRow";
import { Card, SectionHeader, useSafeBottomPadding } from "../../components/Layout";
import { InfoNote } from "../../components/Notice";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { StatusBadge, ticketHistoryBadge, ticketStatusBadge } from "../../components/StatusBadge";
import type { MyTicket, TicketDetail, TicketHistoryRow, TicketSlot } from "../../data/tickets";
import { loadTicketDetail } from "../../data/tickets";
import {
  fullTimeRange,
  monthDayOf,
  ticketCounts,
  ticketName,
  weeklySlotLabel,
  yearDate,
} from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTab } from "../../navigation/StudentShell";
import { colors, radii, sizes, spacing, typography } from "../../theme";
import { useRefreshOnFocus } from "./TicketsScreen";

/** 종료 이유 글(design S-07) */
const END_REASON_TEXT: Record<TicketEndReason, string> = {
  used_up: "횟수를 다 썼어요",
  expired: "유효기간이 지나 만료됐어요",
  refunded: "환불로 끝났어요",
  withdrawn: "탈퇴로 끝났어요",
};

/**
 * 새 수강권 안내(P1 A, InfoNote): 진행 중이고 남은 1회, 또는 다 썼거나 만료로 끝난 수강권에만.
 * 환불·탈퇴로 끝났거나 그 밖의 진행 중·일정 대기에는 없다(design S-07).
 */
function reissueNote(ticket: MyTicket): string | null {
  if (ticket.status === "active" && ticket.remaining_sessions === 1)
    return "마지막 1회가 남았어요. 다 쓴 뒤 트레이너가 새 수강권을 발급하면 이어서 배울 수 있어요.";
  if (
    ticket.status === "ended" &&
    (ticket.end_reason === "used_up" || ticket.end_reason === "expired")
  )
    return "트레이너가 새 수강권을 발급하면 이어서 배울 수 있어요.";
  return null;
}

export function TicketDetailScreen({ ticketId }: { ticketId: string }) {
  const student = useStudent();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTab();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      const now = new Date();
      return { now, detail: await loadTicketDetail(client, studentId, ticketId, now) };
    },
    `${Boolean(client)}:${studentId}:${ticketId}`,
  );
  useRefreshOnFocus(loader.refresh);
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));

  return (
    <View style={styles.screen}>
      <AppBar title="수강권" onBack={back} />
      {loader.state.status === "loading" ? (
        <View style={styles.fill}>{showSkeleton ? <DetailSkeleton /> : null}</View>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="수강권을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.detail === null ? (
        <StateView
          icon="lock"
          title="볼 수 없는 수강권이에요"
          description="내 수강권만 볼 수 있어요."
        >
          <Button label="뒤로 가기" variant="secondary" onPress={back} />
        </StateView>
      ) : (
        <Detail detail={loader.state.data.detail} now={loader.state.data.now} />
      )}
    </View>
  );
}

function Detail({ detail, now }: { detail: TicketDetail; now: Date }) {
  const router = useRouter();
  const safeBottom = useSafeBottomPadding(spacing.space8);
  const { ticket, slots, upcoming, history } = detail;
  const badge = ticketStatusBadge(ticket.status);
  const ended = ticket.status === "ended";
  const note = reissueNote(ticket);
  const openSession = (row: TicketHistoryRow) => {
    markUserRequest();
    router.push(`/lesson/${row.id}` as Href);
  };

  return (
    <ScrollView style={styles.fill} contentContainerStyle={[styles.content, safeBottom]}>
      <View style={styles.header}>
        <StatusBadge label={badge.label} tone={badge.tone} />
        <Text accessibilityRole="header" style={styles.title}>
          {ticketName(ticket)}
        </Text>
        <View style={styles.metaLine}>
          <Icon name="user" size={18} color={colors.inkMuted} />
          <Text style={styles.metaText}>{ticket.trainer_name}</Text>
        </View>
      </View>

      <View style={styles.block}>
        <Card style={styles.infoCard}>
          <InfoRow label="트레이너" value={ticket.trainer_name} divider={false} />
          <InfoRow label="남은 횟수" value={ticketCounts(ticket)} divider />
          <InfoRow label="유효기간" value={`${yearDate(ticket.valid_until)}까지`} divider />
          {ended && ticket.end_reason ? (
            <InfoRow label="종료 이유" value={END_REASON_TEXT[ticket.end_reason]} divider />
          ) : null}
        </Card>
        {note ? <InfoNote text={note} /> : null}
      </View>

      {ended ? null : (
        <View style={styles.section}>
          <SectionHeader title="고정 일정" />
          {slots.length === 0 && !upcoming ? (
            <Card>
              <Text style={styles.bodyMuted}>트레이너가 일정을 입력하면 보여요.</Text>
            </Card>
          ) : (
            <Card style={styles.infoCard}>
              {slots.length > 0 ? (
                <InfoRow label="지금" value={slotLines(slots)} divider={false} />
              ) : null}
              {upcoming ? (
                <InfoRow
                  label={`${monthDayOf(upcoming.effective_from)}부터`}
                  value={slotLines(upcoming.slots)}
                  divider={slots.length > 0}
                />
              ) : null}
            </Card>
          )}
        </View>
      )}

      <View style={styles.section}>
        <SectionHeader title="출결 내역" />
        {history.length === 0 ? (
          <Card>
            <Text style={styles.bodyMuted}>아직 레슨 기록이 없어요.</Text>
          </Card>
        ) : (
          <Card style={styles.listCard}>
            {history.map((row, i) => (
              <HistoryRow
                key={row.id}
                row={row}
                now={now}
                divider={i > 0}
                onPress={() => openSession(row)}
              />
            ))}
          </Card>
        )}
      </View>
    </ScrollView>
  );
}

/** 요일·시각이 여럿이면 한 값 안에서 줄을 나눈다(요일 순) */
function slotLines(slots: TicketSlot[]): string {
  return slots.map(weeklySlotLabel).join("\n");
}

/**
 * 출결 내역 한 줄(SessionRow 모양, design S-07): 날짜(연도 없이) + [보강 회차면 '보강'] → 시각 → 오른쪽 출결 배지.
 * 트레이너·1:1 줄은 쓰지 않는다(머리에 있음).
 */
function HistoryRow({
  row,
  now,
  divider,
  onPress,
}: {
  row: TicketHistoryRow;
  now: Date;
  divider: boolean;
  onPress: () => void;
}) {
  const date = formatSeoulDate(row.starts_at);
  const time = fullTimeRange(row.starts_at, row.ends_at);
  const makeup = row.kind === "makeup";
  const canceled = row.status === "canceled";
  const badge = ticketHistoryBadge(ticketHistoryStatus({ session: row, attendee: row }, now));
  const label = [`${date} ${time}`, makeup ? "보강 회차" : null, badge.label]
    .filter(Boolean)
    .join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
    >
      <View style={styles.rowMain}>
        <View style={styles.titleLine}>
          <Text style={[styles.date, canceled && styles.dateCanceled]}>{date}</Text>
          {makeup ? <StatusBadge label="보강" tone="primary" /> : null}
        </View>
        <Text style={styles.caption}>{time}</Text>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <StatusBadge label={badge.label} tone={badge.tone} />
      </View>
    </Pressable>
  );
}

function DetailSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock width={64} height={24} />
      <SkeletonBlock width="70%" height={30} />
      <SkeletonBlock height={144} radius={radii.radiusLg} />
      {[0, 1, 2].map((i) => (
        <SkeletonBlock key={i} height={64} radius={radii.radiusLg} />
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.screenX, paddingTop: spacing.space6, gap: spacing.space6 },
  header: { gap: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  metaLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  metaText: { ...typography.caption, color: colors.inkMuted },
  block: { gap: spacing.space3 },
  infoCard: { padding: 0, gap: 0 },
  section: { gap: spacing.space3 },
  bodyMuted: { ...typography.body, color: colors.inkMuted },
  listCard: { paddingVertical: 0, gap: 0 },
  row: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { opacity: 0.85 },
  rowMain: { flex: 1, gap: spacing.space1 },
  titleLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2, flexWrap: "wrap" },
  date: { ...typography.bodyStrong, color: colors.ink, flexShrink: 1 },
  dateCanceled: { color: colors.inkMuted },
  caption: { ...typography.caption, color: colors.inkMuted },
});
