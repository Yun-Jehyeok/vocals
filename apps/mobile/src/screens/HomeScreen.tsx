// 학생 홈(홈 탭): 수강 관계가 있으면 S-04, 없으면 S-05(AUTH-02, screens 1장, design 4장).
// S-04: 인사말 → 1회 남음 배너(PAY-07, #180) → 다가오는 레슨(SCH-09) → 해야 할 숙제(HW-11) → 새로 온 피드백(NOTI-02).
// 빈 화면 두 가지(design S-04, #63): 세 섹션이 모두 비었을 때 끝나지 않은 수강권이 있으면 '일정 대기',
// 수강권이 모두 ended면 '수강권 모두 끝남'. 범위 밖 화면으로 가는 줄·버튼은 "준비 중" 안내만(이슈 #63).
// #179: 다가오는 레슨 줄 → 그 회차 S-11(/lesson/<id>), "일정 전체 보기" → 레슨 탭 일정 보기(S-10).
// #180: 1회 남음 배너·수강권 모두 끝남 카드 [수강권 보기] → 그 수강권 S-07. 파일럿에는 결제가 없어 결제 문구가 없다(결정 T3, P1 A).
import {
  findTrainerLinkSlug,
  formatSeoulDate,
  formatSeoulTime12,
  isSameSeoulDay,
  latestEndedTicketPerTrainer,
} from "@vocals/shared";
import type { Href } from "expo-router";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { inputTextStyle } from "../components/inputText";
import { Card, EmptyLine, SectionError, SectionHeader } from "../components/Layout";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import { StatusBadge, homeworkListBadge } from "../components/StatusBadge";
import { hasUnreadNotifications } from "../data/notifications";
import type { HomeData, HomeEnrollment, HomeTicket, MyHomework } from "../data/student";
import { loadHome } from "../data/student";
import { findLinkTrainer } from "../data/trainerLink";
import { linkEntryPath } from "../link/LinkJoin";
import { trainerLinkWebBase } from "../link/webBase";
import { dueLabel, lessonTypeLabel, relativeTime, ticketName } from "../lib/format";
import { markUserRequest } from "../lib/loadingClock";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useGoToTab, useOpenLessons, useStudentData } from "../navigation/StudentShell";
import { useAskPushPermission } from "../push/usePush";
import { ticketPath } from "./tickets/paths";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";

/** 홈에 보이는 줄 수 */
const MAX_ROWS = 3;

export function HomeScreen() {
  const student = useStudent();
  if (!student) return null;
  if (student.enrollmentCount === 0) return <FirstHome nickname={student.me.nickname} />;
  return <StudentHome studentId={student.me.id} nickname={student.me.nickname} />;
}

function Greeting({ nickname, lead }: { nickname: string; lead?: string | null }) {
  return (
    <View style={styles.greeting}>
      <Text accessibilityRole="header" style={styles.display}>
        {`안녕하세요, ${nickname}님`}
      </Text>
      {lead ? <Text style={styles.lead}>{lead}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// S-04
// ---------------------------------------------------------------------------

function StudentHome({ studentId, nickname }: { studentId: string; nickname: string }) {
  const { client } = useAuth();
  const { version } = useStudentData();
  const insets = useSafeAreaInsets();
  const loader = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      const now = new Date();
      return { now, home: await loadHome(client, studentId, now) };
    },
    `${Boolean(client)}:${studentId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  // 홈이 처음 그려진 뒤(로딩이 끝난 뒤) 알림 권한을 한 번 묻는다(#85 NOTI-01, design.md “알림 권한 창”)
  useAskPushPermission(loader.state.status !== "loading");

  const refreshControl = (
    <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
  );
  // 맨 위 종 버튼 줄(56)이 인사말 위 여백을 대신한다(design.md S-04 종 버튼 #85)
  const contentStyle = {
    paddingTop: insets.top,
    paddingBottom: spacing.space8,
  };
  const bellRow = <BellRow studentId={studentId} />;

  if (loader.state.status === "loading") {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={[styles.content, contentStyle]}>
        {bellRow}
        {showSkeleton ? <HomeSkeleton /> : null}
      </ScrollView>
    );
  }

  const failedAll =
    loader.state.status === "error" ||
    (!loader.state.data.home.tickets.ok &&
      !loader.state.data.home.upcoming.ok &&
      !loader.state.data.home.homeworks.ok &&
      !loader.state.data.home.feedback.ok);
  if (loader.state.status === "error" || failedAll) {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, contentStyle]}
        refreshControl={refreshControl}
      >
        {bellRow}
        <Greeting nickname={nickname} />
        <StateView
          icon="alert-circle"
          tone="danger"
          title="홈을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      </ScrollView>
    );
  }

  const { now, home } = loader.state.data;
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, contentStyle]}
      refreshControl={refreshControl}
    >
      {bellRow}
      <HomeContent nickname={nickname} home={home} now={now} onRetry={loader.reload} />
    </ScrollView>
  );
}

/**
 * S-04 맨 위 줄의 알림 종 버튼(design.md BellButton #85, NOTI-02). 누르면 C-06.
 * 읽지 않은 알림이 있으면 점(숫자 없음)과 라벨 “알림, 읽지 않은 알림 있음”. 홈에 돌아올 때마다 다시 본다.
 */
function BellRow({ studentId }: { studentId: string }) {
  const { client } = useAuth();
  const { version } = useStudentData();
  const router = useRouter();
  // 마지막으로 본 결과와 그때의 데이터 버전. 알림을 읽으면(#83 S-16, #85 C-06·푸시) 버전이 바뀌어 다시 본다
  const [checked, setChecked] = useState<{ version: number; unread: boolean } | null>(null);
  const unread = checked?.unread ?? false;
  useFocusEffect(
    useCallback(() => {
      if (!client) return undefined;
      let active = true;
      hasUnreadNotifications(client, studentId)
        .then((value) => {
          if (active) setChecked({ version, unread: value });
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, [client, studentId, version]),
  );
  return (
    <View style={styles.bellRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={unread ? "알림, 읽지 않은 알림 있음" : "알림"}
        onPress={() => {
          markUserRequest();
          router.push("/notifications" as Href);
        }}
        style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
      >
        <Icon name="bell" color={colors.ink} />
        {unread ? <View style={styles.bellDot} /> : null}
      </Pressable>
    </View>
  );
}

type EmptyMode = "waiting" | "ended" | null;

/** 수강권이 하나도 없는 수강 관계(파일럿 링크 합류 직후, #81). 수강 관계를 못 읽으면 없는 것으로 본다 */
function ticketlessEnrollments(home: HomeData): HomeEnrollment[] {
  if (!home.enrollments.ok || !home.tickets.ok) return [];
  const withTicket = new Set(home.tickets.data.map((t) => t.enrollment_id));
  return home.enrollments.data.filter((e) => !withTicket.has(e.id));
}

function emptyMode(home: HomeData): EmptyMode {
  const { tickets, upcoming, homeworks, feedback } = home;
  if (!tickets.ok || !upcoming.ok || !homeworks.ok || !feedback.ok) return null;
  const allEmpty =
    upcoming.data.length === 0 && homeworks.data.pending.length === 0 && feedback.data.length === 0;
  const ticketless = ticketlessEnrollments(home);
  if (!allEmpty || (tickets.data.length === 0 && ticketless.length === 0)) return null;
  // 일정 대기: 끝나지 않은 수강권이 있거나 수강권 없는 수강 관계가 있을 때(design S-04, #81)
  return tickets.data.some((t) => t.status !== "ended") || ticketless.length > 0
    ? "waiting"
    : "ended";
}

function HomeContent({
  nickname,
  home,
  now,
  onRetry,
}: {
  nickname: string;
  home: HomeData;
  now: Date;
  onRetry: () => void;
}) {
  const router = useRouter();
  const goToTab = useGoToTab();
  const openLessons = useOpenLessons();
  const mode = emptyMode(home);
  const pending = home.homeworks.ok ? home.homeworks.data.pending : [];
  const dueToday = pending.filter(
    (h) => isSameSeoulDay(h.due_at, now) && new Date(h.due_at).getTime() > now.getTime(),
  ).length;
  const lead =
    mode === "waiting"
      ? "수강을 시작했어요."
      : mode === "ended"
        ? "지금 듣고 있는 수강권이 없어요."
        : dueToday > 0
          ? `오늘은 마감인 숙제가 ${dueToday}개 있어요.`
          : null;
  const openTicket = (ticketId: string) => {
    markUserRequest();
    router.push(ticketPath(ticketId) as Href);
  };
  // PAY-07: 끝나지 않은 수강권 중 1회 남은 것(여럿이면 첫 하나)
  const rebook = home.tickets.ok
    ? home.tickets.data.find((t) => t.status !== "ended" && t.remaining_sessions === 1)
    : undefined;

  return (
    <>
      <Greeting nickname={nickname} lead={lead} />

      {rebook ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${rebookTitle(rebook)}, 수강권 보기`}
          onPress={() => openTicket(rebook.id)}
          style={({ pressed }) => [styles.banner, pressed && styles.pressed]}
        >
          <Icon name="alert-circle" color={colors.warningInk} />
          <View style={styles.bannerText}>
            <Text style={styles.bannerTitle}>{rebookTitle(rebook)}</Text>
            <Text style={styles.bannerAction}>수강권 보기</Text>
          </View>
          <Icon name="chevron-right" color={colors.warningInk} />
        </Pressable>
      ) : null}

      <View style={styles.section}>
        <SectionHeader
          title="다가오는 레슨"
          action={
            mode ? undefined : { label: "일정 전체 보기", onPress: () => openLessons("schedule") }
          }
        />
        {mode === "waiting" && home.tickets.ok ? (
          <>
            {home.tickets.data
              .filter((t) => t.status !== "ended")
              .map((t) => (
                <WaitingTicketCard key={t.id} ticket={t} />
              ))}
            {ticketlessEnrollments(home).map((e) => (
              <WaitingEnrollmentCard key={e.id} enrollment={e} />
            ))}
          </>
        ) : mode === "ended" && home.tickets.ok ? (
          <EndedTickets
            tickets={home.tickets.data}
            onOpen={openTicket}
            onFindOther={() => goToTab("find")}
          />
        ) : !home.upcoming.ok ? (
          <SectionError onRetry={onRetry} />
        ) : home.upcoming.data.length === 0 ? (
          <EmptyLine text="다가오는 레슨이 없어요." />
        ) : (
          <Card style={styles.listCard}>
            {home.upcoming.data.slice(0, MAX_ROWS).map((lesson, i) => (
              <Pressable
                key={lesson.id}
                accessibilityRole="button"
                onPress={() => {
                  markUserRequest();
                  router.push(`/lesson/${lesson.id}` as Href);
                }}
                style={({ pressed }) => [
                  styles.row,
                  i > 0 && styles.rowDivider,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.rowMain}>
                  <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle}>
                      {`${formatSeoulDate(lesson.starts_at)} ${formatSeoulTime12(lesson.starts_at)}`}
                    </Text>
                    <StatusBadge label={lessonTypeLabel(lesson.lesson_type)} tone="primary" />
                  </View>
                  <Text style={styles.meta}>
                    {[lesson.trainer_name, lesson.group_name, `${lesson.minutes}분`]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                  {lesson.place ? (
                    <View style={styles.placeLine}>
                      <Icon name="map-pin" size={14} color={colors.inkMuted} />
                      <Text style={styles.meta}>{lesson.place}</Text>
                    </View>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </Card>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader
          title="해야 할 숙제"
          action={mode ? undefined : { label: "전체 보기", onPress: () => openLessons("homework") }}
        />
        {mode === "waiting" ? (
          <EmptyLine text="지금 해야 할 숙제가 없어요. 레슨이 끝나면 트레이너가 숙제를 올려요." />
        ) : mode === "ended" ? (
          <EmptyLine text="지금 해야 할 숙제가 없어요." />
        ) : !home.homeworks.ok ? (
          <SectionError onRetry={onRetry} />
        ) : pending.length === 0 ? (
          <EmptyLine text="지금 해야 할 숙제가 없어요." />
        ) : (
          <Card style={styles.listCard}>
            {pending.slice(0, MAX_ROWS).map((h, i) => (
              <HomeworkRow
                key={h.id}
                homework={h}
                now={now}
                divider={i > 0}
                onPress={() => {
                  markUserRequest();
                  router.push(`/homework/${h.id}`);
                }}
              />
            ))}
          </Card>
        )}
      </View>

      <View style={styles.section}>
        <SectionHeader title="새로 온 피드백" />
        {mode ? (
          <EmptyLine text="아직 새 피드백이 없어요." />
        ) : !home.feedback.ok ? (
          <SectionError onRetry={onRetry} />
        ) : home.feedback.data.length === 0 ? (
          <EmptyLine text="아직 새 피드백이 없어요." />
        ) : (
          <Card style={styles.listCard}>
            {home.feedback.data.slice(0, MAX_ROWS).map((f, i) => (
              <Pressable
                key={f.submission_id}
                accessibilityRole="button"
                onPress={() => {
                  // #176 줄을 누르면 그 제출의 S-16(피드백 보기)을 연다(HW-10, NOTI-02).
                  markUserRequest();
                  router.push(`/submission/${f.submission_id}`);
                }}
                style={({ pressed }) => [
                  styles.row,
                  i > 0 && styles.rowDivider,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.rowMain}>
                  <Text numberOfLines={2} style={styles.rowTitle}>
                    {f.homework_title}
                  </Text>
                  <Text style={styles.meta}>
                    {`${f.trainer_name} · ${f.ordinal}번째 제출 · ${relativeTime(f.notified_at, now)}`}
                  </Text>
                </View>
                <StatusBadge label={`피드백 ${f.feedback_count}개`} tone="primary" />
              </Pressable>
            ))}
          </Card>
        )}
      </View>
    </>
  );
}

export function HomeworkRow({
  homework,
  now,
  divider,
  onPress,
  meta,
}: {
  homework: MyHomework;
  now: Date;
  divider: boolean;
  onPress: () => void;
  meta?: string;
}) {
  const badge = homeworkListBadge(homework);
  const metaText = meta ?? `${homework.trainer_name} · ${dueLabel(homework.due_at, now)}`;
  // 줄 하나를 한 문장으로 읽는다(제목, 메타, 상태). 배지는 이름에 넣었으므로 따로 읽히지 않게 숨긴다
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${homework.title}, ${metaText}, ${badge.label}`}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.rowDivider, pressed && styles.pressed]}
    >
      <View style={styles.rowMain}>
        <Text numberOfLines={2} style={styles.rowTitle}>
          {homework.title}
        </Text>
        <Text style={styles.meta}>{metaText}</Text>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <StatusBadge label={badge.label} tone={badge.tone} />
      </View>
    </Pressable>
  );
}

function WaitingTicketCard({ ticket }: { ticket: HomeTicket }) {
  const waiting = ticket.status === "waiting_schedule";
  return (
    <Card>
      <View style={styles.rowTitleLine}>
        <Text style={styles.rowTitle}>{`${ticket.trainer_name} · ${ticketName(ticket)}`}</Text>
        <StatusBadge
          label={waiting ? "일정 대기" : "진행 중"}
          tone={waiting ? "warning" : "primary"}
        />
      </View>
      <View style={styles.placeLine}>
        <Icon name="clock" size={16} color={colors.inkMuted} />
        <Text style={styles.meta}>트레이너가 일정을 입력하면 알려 드려요</Text>
      </View>
    </Card>
  );
}

/** 수강권 없는 수강 관계의 '일정 대기' 카드: 제목 줄은 트레이너 이름 하나(design 5장 "#81 S-04 일정 대기 카드") */
function WaitingEnrollmentCard({ enrollment }: { enrollment: HomeEnrollment }) {
  return (
    <Card>
      <View style={styles.rowTitleLine}>
        <Text style={styles.rowTitle}>{enrollment.trainer_name}</Text>
        <StatusBadge label="일정 대기" tone="warning" />
      </View>
      <View style={styles.placeLine}>
        <Icon name="clock" size={16} color={colors.inkMuted} />
        <Text style={styles.meta}>트레이너가 일정을 입력하면 알려 드려요</Text>
      </View>
    </Card>
  );
}

/** 트레이너마다 가장 최근에 끝난 수강권 카드 하나(design S-04 수강권 모두 끝남, #63·#180) */
function EndedTickets({
  tickets,
  onOpen,
  onFindOther,
}: {
  tickets: HomeTicket[];
  onOpen: (ticketId: string) => void;
  onFindOther: () => void;
}) {
  return (
    <View style={styles.cards}>
      {latestEndedTicketPerTrainer(tickets).map((t) => (
        <Card key={t.id}>
          <View style={styles.rowTitleLine}>
            <Text style={styles.rowTitle}>{`${t.trainer_name} · ${ticketName(t)}`}</Text>
            <StatusBadge label="종료" tone="neutral" />
          </View>
          <View style={styles.placeLine}>
            <Icon name="check" size={16} color={colors.inkMuted} />
            <Text style={[styles.meta, styles.flex]}>
              수강권이 끝났어요. 트레이너가 새 수강권을 발급하면 이어서 배울 수 있어요.
            </Text>
          </View>
          <Button label="수강권 보기" variant="secondary" size="md" onPress={() => onOpen(t.id)} />
        </Card>
      ))}
      <View style={styles.center}>
        <Button label="다른 트레이너 찾기 ›" variant="text" size="md" onPress={onFindOther} />
      </View>
    </View>
  );
}

/** 1회 남음 배너 제목 “한소리 트레이너 1:1 수강권이 1회 남았어요” (PAY-07) */
function rebookTitle(ticket: HomeTicket): string {
  return `${ticket.trainer_name} 트레이너 ${lessonTypeLabel(ticket.lesson_type)} 수강권이 1회 남았어요`;
}

function HomeSkeleton() {
  return (
    <Skeleton style={styles.skeleton}>
      <SkeletonBlock width="70%" height={34} />
      {["다가오는 레슨", "해야 할 숙제", "새로 온 피드백"].map((title) => (
        <View key={title} style={styles.section}>
          <Text style={styles.skeletonTitle}>{title}</Text>
          <SkeletonBlock height={72} radius={radii.radiusLg} />
          <SkeletonBlock height={72} radius={radii.radiusLg} />
        </View>
      ))}
    </Skeleton>
  );
}

// ---------------------------------------------------------------------------
// S-05
// ---------------------------------------------------------------------------

/** S-05 링크 오류(design S05-link-error). 형식이 맞지 않는 글과 볼 수 없는 트레이너를 구분하지 않는다(TRN-02) */
const LINK_ERROR = "열 수 없는 링크예요. 트레이너에게 받은 링크를 그대로 붙여 넣어 주세요.";
/** 확인하다 연결이 끊긴 경우(아트보드 없음. 링크 오류와 같은 자리) */
const LINK_CHECK_FAILED = "링크를 확인하지 못했어요. 연결을 확인하고 다시 시도해 주세요.";

function FirstHome({ nickname }: { nickname: string }) {
  const insets = useSafeAreaInsets();
  const goToTab = useGoToTab();
  const router = useRouter();
  const { client } = useAuth();
  const [link, setLink] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // [링크 열기](MKT-01, TRN-02, #81 완료 조건 21·22): 글 안의 처음 링크 → 트레이너를 볼 수 있으면 S-01 링크 진입, 아니면 링크 오류
  const onOpen = async () => {
    if (checking) return;
    const slug = findTrainerLinkSlug(link, [trainerLinkWebBase()]);
    if (!slug) {
      setError(LINK_ERROR);
      return;
    }
    if (!client) return;
    setError(null);
    setChecking(true);
    try {
      const trainer = await findLinkTrainer(client, slug);
      if (trainer.kind === "unavailable") {
        setError(LINK_ERROR);
        return;
      }
      markUserRequest();
      router.push(linkEntryPath(slug) as Href);
    } catch {
      setError(LINK_CHECK_FAILED);
    } finally {
      setChecking(false);
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.space6, paddingBottom: spacing.space8 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <Greeting nickname={nickname} lead="아직 수강 중인 트레이너가 없어요." />
      <Card>
        <Text style={styles.cardTitle}>트레이너 찾기</Text>
        <Text style={styles.body}>지역, 장르, 가격대로 나에게 맞는 트레이너를 찾아보세요.</Text>
        <Button label="트레이너 찾기" onPress={() => goToTab("find")} />
      </Card>
      <Card>
        <Text style={styles.cardTitle}>트레이너에게 받은 링크가 있나요?</Text>
        <View style={styles.field}>
          <Text nativeID="trainer-link-label" style={styles.fieldLabel}>
            트레이너 링크
          </Text>
          <TextInput
            accessibilityLabelledBy="trainer-link-label"
            value={link}
            onChangeText={(value) => {
              setLink(value);
              setError(null);
            }}
            editable={!checking}
            placeholder="링크를 붙여 넣어 주세요"
            placeholderTextColor={colors.inkMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={[
              styles.input,
              link ? styles.inputFilled : null,
              error ? styles.inputError : null,
              inputTextStyle(false),
            ]}
          />
          {error ? (
            <View style={styles.errorLine}>
              <Icon name="alert-circle" size={16} color={colors.dangerInk} />
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
            </View>
          ) : null}
        </View>
        <Button
          label={checking ? "확인하는 중…" : "링크 열기"}
          accessibilityLabel="링크 열기"
          variant="secondary"
          busy={checking}
          onPress={() => void onOpen()}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { paddingHorizontal: spacing.screenX, gap: spacing.space8 },
  flex: { flex: 1 },
  center: { alignItems: "center" },
  // 바탕 없는 높이 56 줄, 오른쪽 여백 8(화면 여백 20 안쪽으로 12 당긴다). 아래 인사말과의 사이는 0
  bellRow: {
    height: sizes.appBar,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    marginRight: spacing.space2 - spacing.screenX,
    marginBottom: -spacing.space8,
  },
  bell: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  bellDot: {
    position: "absolute",
    top: 10,
    left: 27,
    width: 10,
    height: 10,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surfaceSunken,
  },
  greeting: { gap: spacing.space2 },
  display: { ...typography.display, color: colors.ink },
  lead: { ...typography.body, color: colors.inkMuted },
  pressed: { opacity: 0.85 },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    backgroundColor: colors.warningSoft,
    borderRadius: radii.radiusMd,
    padding: spacing.space4,
    minHeight: sizes.listItemMin,
  },
  bannerText: { flex: 1, gap: spacing.space1 },
  bannerTitle: { ...typography.bodyStrong, color: colors.warningInk },
  bannerAction: { ...typography.label, color: colors.warningInk },
  section: { gap: spacing.space3 },
  cards: { gap: spacing.space4 },
  listCard: { paddingVertical: 0, gap: 0 },
  row: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  rowMain: { flex: 1, gap: spacing.space1 },
  rowTitleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    flexWrap: "wrap",
  },
  rowTitle: { ...typography.bodyStrong, color: colors.ink, flexShrink: 1 },
  meta: { ...typography.caption, color: colors.inkMuted },
  placeLine: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  cardTitle: { ...typography.title2, color: colors.ink },
  body: { ...typography.body, color: colors.inkMuted },
  field: { gap: spacing.space2 },
  fieldLabel: { ...withWeight(typography.label, "700"), color: colors.ink },
  input: {
    ...typography.body,
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    paddingHorizontal: spacing.space4,
    color: colors.ink,
  },
  inputFilled: { borderWidth: 2, borderColor: colors.primary },
  inputError: { borderWidth: 2, borderColor: colors.danger },
  errorLine: { flexDirection: "row", alignItems: "flex-start", gap: spacing.space1 },
  errorText: { ...typography.caption, color: colors.dangerInk, flex: 1 },
  skeleton: { gap: spacing.space8 },
  skeletonTitle: { ...typography.title2, color: colors.ink },
});
