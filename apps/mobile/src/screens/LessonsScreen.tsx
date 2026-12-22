// 레슨 탭(design S-13·S-10): 제목 "레슨" → 숙제 / 일정 → 트레이너 칩(전체·트레이너 이름) → 고른 보기.
// S-13 숙제(HW-11): 미제출(마감 지남 → 마감 임박 → 마감 가까운 순) / 제출됨. 숙제를 누르면 S-14.
// S-10 일정(#179, SCH-09): 같은 탭 안의 보기(결정 T1). 칩은 두 보기가 함께 쓰고 오가도 유지된다.
// 고른 보기는 학생 화면 틀(StudentShell)에 남는다. S-11에서 돌아오거나 탭을 다시 열면 일정을 다시 읽는다.
import { formatSeoulDate } from "@vocals/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { FilterChip, SegmentedControl } from "../components/Chips";
import { Card, SectionHeader } from "../components/Layout";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import type { MyHomework } from "../data/student";
import { loadMyHomeworks } from "../data/student";
import { loadMyTrainers } from "../data/studentSchedule";
import { markUserRequest } from "../lib/loadingClock";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useLessonsView } from "../navigation/StudentShell";
import { colors, radii, spacing, typography } from "../theme";
import { HomeworkRow } from "./HomeScreen";
import { ScheduleBody, nearEnd, useStudentSchedule } from "./ScheduleView";

export function LessonsScreen() {
  const student = useStudent();
  const { client } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      const now = new Date();
      const [homeworks, trainers] = await Promise.all([
        loadMyHomeworks(client, studentId, now),
        // 칩에 쓰는 수강 트레이너. 못 읽으면 숙제를 낸 트레이너만 칩으로 둔다
        loadMyTrainers(client, studentId).catch(() => []),
      ]);
      return { now, homeworks, trainers };
    },
    `${Boolean(client)}:${studentId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const [trainerId, setTrainerId] = useState<string | null>(null);
  const [view, setView] = useLessonsView();
  const schedule = useStudentSchedule(studentId, trainerId, view === "schedule");
  const [pulling, setPulling] = useState(false);

  // S-11·S-14에서 돌아오면 일정을 다시 읽는다(#178의 시간 변경·취소가 바로 보이게). 처음 열 때는 위 읽기가 한다
  const firstFocus = useRef(true);
  const latest = useRef({ view, refresh: schedule.refresh });
  useEffect(() => {
    latest.current = { view, refresh: schedule.refresh };
  });
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      if (latest.current.view === "schedule") void latest.current.refresh();
    }, []),
  );

  const data = loader.state.status === "ready" ? loader.state.data : null;
  const all = data ? [...data.homeworks.pending, ...data.homeworks.submitted] : [];
  // 칩: 숙제 보기는 숙제를 낸 트레이너(처음 나온 순서, S-13), 일정 보기는 수강 트레이너 + 숙제를 낸 트레이너(S-10).
  // 고른 트레이너는 어느 보기에서도 칩으로 남는다(결정 T1)
  const homeworkTrainers = new Map(all.map((h) => [h.trainer_id, h.trainer_name]));
  const scheduleTrainers = new Map([
    ...(data?.trainers ?? []).map((t) => [t.id, t.name] as const),
    ...homeworkTrainers,
  ]);
  const chipSource = view === "schedule" ? scheduleTrainers : homeworkTrainers;
  if (trainerId !== null && !chipSource.has(trainerId)) {
    const name = scheduleTrainers.get(trainerId);
    if (name !== undefined) chipSource.set(trainerId, name);
  }
  const trainers = [...chipSource.entries()];
  // 일정 보기는 수강 트레이너가 둘 이상일 때만 칩 줄을 그린다(design S-10)
  const showChips = view === "schedule" ? trainers.length >= 2 : trainers.length > 0;
  const byTrainer = (h: MyHomework) => trainerId === null || h.trainer_id === trainerId;
  const pending = data ? data.homeworks.pending.filter(byTrainer) : [];
  const submitted = data ? data.homeworks.submitted.filter(byTrainer) : [];
  const open = (h: MyHomework) => {
    markUserRequest();
    router.push(`/homework/${h.id}`);
  };

  const onRefresh = async () => {
    setPulling(true);
    try {
      await (view === "schedule"
        ? Promise.all([loader.refresh(), schedule.refresh()])
        : loader.refresh());
    } finally {
      setPulling(false);
    }
  };

  return (
    <ScrollView
      // 보기를 바꾸면 스크롤은 맨 위(design #179 진입·전환)
      key={view}
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.space4, paddingBottom: spacing.space8 },
      ]}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onRefresh()} />}
      onScroll={(e) => {
        if (view === "schedule" && nearEnd(e)) schedule.loadMore();
      }}
      scrollEventThrottle={100}
    >
      <Text accessibilityRole="header" style={styles.title}>
        레슨
      </Text>
      <SegmentedControl
        options={[
          { key: "homework", label: "숙제" },
          { key: "schedule", label: "일정" },
        ]}
        selectedKey={view}
        onSelect={(key) => {
          markUserRequest();
          setView(key);
        }}
      />
      {showChips ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <FilterChip
            label="전체"
            selected={trainerId === null}
            onPress={() => setTrainerId(null)}
          />
          {trainers.map(([id, name]) => (
            <FilterChip
              key={id}
              label={name}
              selected={trainerId === id}
              onPress={() => setTrainerId(id)}
            />
          ))}
        </ScrollView>
      ) : null}

      {view === "schedule" ? (
        <ScheduleBody schedule={schedule} />
      ) : loader.state.status === "loading" ? (
        showSkeleton ? (
          <Skeleton style={styles.sections}>
            {["미제출", "제출됨"].map((title) => (
              <View key={title} style={styles.section}>
                <Text style={styles.sectionTitle}>{title}</Text>
                <SkeletonBlock height={72} radius={radii.radiusLg} />
                <SkeletonBlock height={72} radius={radii.radiusLg} />
              </View>
            ))}
          </Skeleton>
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="숙제를 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : all.length === 0 ? (
        <StateView
          icon="inbox"
          title="아직 받은 숙제가 없어요"
          description="레슨이 끝나면 트레이너가 숙제를 올려요. 숙제가 오면 알림으로 알려 드려요."
        />
      ) : pending.length === 0 && submitted.length === 0 ? (
        <StateView icon="inbox" title="이 트레이너에게 받은 숙제가 없어요" />
      ) : (
        <View style={styles.sections}>
          {pending.length > 0 ? (
            <View style={styles.section}>
              <SectionHeader title="미제출" count={pending.length} />
              <Card style={styles.listCard}>
                {pending.map((h, i) => (
                  <HomeworkRow
                    key={h.id}
                    homework={h}
                    now={loader.state.status === "ready" ? loader.state.data.now : new Date()}
                    divider={i > 0}
                    onPress={() => open(h)}
                  />
                ))}
              </Card>
            </View>
          ) : null}
          {submitted.length > 0 ? (
            <View style={styles.section}>
              <SectionHeader title="제출됨" count={submitted.length} />
              <Card style={styles.listCard}>
                {submitted.map((h, i) => (
                  <HomeworkRow
                    key={h.id}
                    homework={h}
                    now={loader.state.status === "ready" ? loader.state.data.now : new Date()}
                    divider={i > 0}
                    meta={`${h.trainer_name} · ${formatSeoulDate(h.due_at)} 마감 · 제출 ${h.submission_count}번`}
                    onPress={() => open(h)}
                  />
                ))}
              </Card>
            </View>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { paddingHorizontal: spacing.screenX, gap: spacing.space4 },
  title: { ...typography.title1, color: colors.ink },
  chips: { gap: spacing.space2 },
  sections: { gap: spacing.space8, marginTop: spacing.space2 },
  section: { gap: spacing.space3 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  listCard: { paddingVertical: 0, gap: 0 },
});
