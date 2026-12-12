// T-12 레슨 회차 상세(SCH-03, SCH-06, SCH-09, ATT-03, ATT-05, HW-01, design T-12). 탭바 없음.
// 배지 → 일시 → 메타 → 학생(출결 배지) → [출결 체크](시작했고 none 학생이 있을 때, → T-13) → 이 회차 숙제(→ T-17)
// → 회차 관리 → 하단 고정 [숙제 등록](→ T-15). 취소된 회차는 안내 카드만 두고 숙제·출결 체크·회차 관리·[숙제 등록]을 그리지 않는다.
// [출결 체크]는 시작한 회차(끝나기 전 포함)에 보인다(결정 2026-12-09 (1), #73). 일정 변경·회차 취소는 "준비 중" 안내만(#71).
// 다른 트레이너의 회차는 RLS로 0행이라 "볼 수 없음" 상태다.
import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { Card, SectionHeader, useSafeBottomPadding } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { SessionDetailData } from "../../data/trainer";
import { loadSessionDetail, sessionHasRecordable } from "../../data/trainer";
import {
  dueLabel,
  initials,
  minutesBetween,
  sessionWhen,
  ticketName,
  timeRange,
} from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { showPreparing } from "../../lib/preparing";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab, useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, shadows, sizes, spacing, typography } from "../../theme";
import {
  Badges,
  CANCELED_BADGE,
  Chevron,
  ListRow,
  attendanceBadge,
  isEnded,
  sessionKindBadge,
  trainerStyles as ts,
} from "./common";

export function SessionDetailScreen({ sessionId }: { sessionId: string }) {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return { now: new Date(), detail: await loadSessionDetail(client, trainerId, sessionId) };
    },
    `${Boolean(client)}:${trainerId}:${sessionId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("home"));
  const register = () => {
    markUserRequest();
    router.push(`/session/${sessionId}/new-homework`);
  };

  return (
    <View style={ts.detailScreen}>
      <AppBar title="레슨 회차" onBack={back} />
      {loader.state.status === "loading" ? (
        <>
          <View style={ts.fill}>{showSkeleton ? <DetailSkeleton /> : null}</View>
          <BottomBar disabled onPress={register} />
        </>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="회차를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data.detail === null ? (
        <StateView
          icon="lock"
          title="이 회차를 볼 수 없어요"
          description="내 레슨 회차만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <>
          <Detail detail={loader.state.data.detail} now={loader.state.data.now} />
          {loader.state.data.detail.session.status === "canceled" ? null : (
            <BottomBar onPress={register} />
          )}
        </>
      )}
    </View>
  );
}

function Detail({ detail, now }: { detail: SessionDetailData; now: Date }) {
  const router = useRouter();
  const { session, homeworks } = detail;
  const canceled = session.status === "canceled";
  const ended = isEnded(session, now);
  const group = Boolean(session.group_class_id);
  const first = session.attendees[0];
  const who = group
    ? `${session.group_name ?? "그룹"} · 학생 ${session.attendees.length}명`
    : [first?.nickname, first?.ticket ? ticketName(first.ticket) : null]
        .filter(Boolean)
        .join(" · ");
  // 취소된 회차에는 하단 [숙제 등록] 바가 없다: 그때만 아래쪽 안전 영역을 더한다(바가 있으면 바가 더한다, #105)
  const safeBottom = useSafeBottomPadding(spacing.space8, !canceled);

  return (
    <ScrollView style={ts.fill} contentContainerStyle={[ts.detailContent, safeBottom]}>
      <View style={styles.headerBlock}>
        <Badges badges={[sessionKindBadge(session), canceled ? CANCELED_BADGE : null]} />
        <Text accessibilityRole="header" style={ts.title1}>
          {sessionWhen(session.starts_at, now)}
        </Text>
        <View style={ts.metaLine}>
          <Icon name="clock" size={18} color={colors.inkMuted} />
          <Text style={ts.metaLineText}>
            {`${timeRange(session.starts_at, session.ends_at)} · ${minutesBetween(session.starts_at, session.ends_at)}분`}
          </Text>
        </View>
        <View style={ts.metaLine}>
          <Icon name={group ? "users" : "user"} size={18} color={colors.inkMuted} />
          <Text style={ts.metaLineText}>{who}</Text>
        </View>
      </View>

      {canceled ? (
        <Card>
          <Text style={styles.cardTitle}>취소된 회차예요</Text>
          <Text style={ts.bodyMuted}>취소된 회차에는 숙제를 낼 수 없어요.</Text>
        </Card>
      ) : null}

      <View style={ts.section}>
        <SectionHeader title="학생" count={session.attendees.length} />
        <Card style={ts.listCard}>
          {session.attendees.map((a, i) => (
            <ListRow
              key={a.student_id}
              divider={i > 0}
              leading={<Avatar imageUrl={null} text={initials(a.nickname, "start")} size={40} />}
              trailing={<Badges badges={[attendanceBadge(a.attendance, ended)]} />}
            >
              <Text style={ts.rowTitle}>{a.nickname}</Text>
            </ListRow>
          ))}
        </Card>
        {!canceled && sessionHasRecordable(session, now) ? (
          <Button
            label="출결 체크"
            variant="secondary"
            size="md"
            onPress={() => {
              markUserRequest();
              router.push(`/session/${session.id}/attendance`);
            }}
          />
        ) : null}
      </View>

      {canceled ? null : (
        <>
          <View style={ts.section}>
            <SectionHeader title="이 회차 숙제" count={homeworks.length} />
            {homeworks.length === 0 ? (
              <Card>
                <Text style={styles.cardTitle}>이 회차에 낸 숙제가 없어요.</Text>
                <Text style={ts.bodyMuted}>숙제를 등록하면 학생의 홈과 숙제 목록에 보여요.</Text>
              </Card>
            ) : (
              <Card style={ts.listCard}>
                {homeworks.map((h, i) => (
                  <ListRow
                    key={h.id}
                    divider={i > 0}
                    onPress={() => {
                      markUserRequest();
                      router.push(`/trainer-homework/${h.id}`);
                    }}
                    trailing={<Chevron />}
                  >
                    <Text numberOfLines={2} style={ts.rowTitle}>
                      {h.title}
                    </Text>
                    <Text style={ts.meta}>
                      {`${dueLabel(h.due_at, now)} · ${h.target_count}명 중 ${h.submitted_count}명 제출`}
                    </Text>
                  </ListRow>
                ))}
              </Card>
            )}
          </View>

          <View style={ts.section}>
            <SectionHeader title="회차 관리" />
            <Card style={ts.listCard}>
              <ManageRow
                title="일정 변경"
                description="이 회차의 날짜·시간을 바꿔요"
                onPress={() => showPreparing("일정 변경")}
              />
              <ManageRow
                divider
                danger
                title="회차 취소"
                description="사전 취소는 수강권이 차감되지 않아요"
                onPress={() => showPreparing("회차 취소")}
              />
            </Card>
          </View>
        </>
      )}
    </ScrollView>
  );
}

function ManageRow({
  title,
  description,
  onPress,
  divider = false,
  danger = false,
}: {
  title: string;
  description: string;
  onPress: () => void;
  divider?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.manageRow, divider && styles.divider, pressed && ts.pressed]}
    >
      <View style={ts.fill}>
        <Text style={[ts.rowTitle, danger && styles.danger]}>{title}</Text>
        <Text style={ts.meta}>{description}</Text>
      </View>
      <Chevron />
    </Pressable>
  );
}

function BottomBar({ onPress, disabled = false }: { onPress: () => void; disabled?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.space3 }]}>
      <Button label="숙제 등록" disabled={disabled} onPress={onPress} />
    </View>
  );
}

function DetailSkeleton() {
  return (
    <Skeleton style={ts.detailContent}>
      <SkeletonBlock width={80} height={24} />
      <SkeletonBlock width="70%" height={30} />
      <SkeletonBlock width="50%" height={20} />
      <SkeletonBlock height={160} radius={radii.radiusLg} />
      <SkeletonBlock height={88} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  headerBlock: { gap: spacing.space2 },
  cardTitle: { ...typography.bodyStrong, color: colors.ink },
  manageRow: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  danger: { color: colors.dangerInk },
  bottomBar: {
    paddingHorizontal: spacing.screenX,
    paddingVertical: spacing.space3,
    backgroundColor: colors.surface,
    ...shadows.shadowBottomBar,
  },
});
