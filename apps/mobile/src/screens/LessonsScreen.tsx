// S-13 숙제 목록(레슨 탭, HW-11, design S-13): 제목 "레슨" → 숙제 / 일정 → 트레이너 칩(전체·트레이너 이름)
// → 미제출(마감 지남 → 마감 임박 → 마감 가까운 순) / 제출됨. 숙제를 누르면 S-14. '일정' 보기는 "준비 중" 안내(이슈 #63).
import { formatSeoulDate } from "@vocals/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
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
import { markUserRequest } from "../lib/loadingClock";
import { showPreparing } from "../lib/preparing";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { colors, radii, spacing, typography } from "../theme";
import { HomeworkRow } from "./HomeScreen";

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
      return { now, homeworks: await loadMyHomeworks(client, studentId, now) };
    },
    `${Boolean(client)}:${studentId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const [trainerId, setTrainerId] = useState<string | null>(null);

  const data = loader.state.status === "ready" ? loader.state.data : null;
  const all = data ? [...data.homeworks.pending, ...data.homeworks.submitted] : [];
  // 칩: 숙제를 낸 트레이너(처음 나온 순서)
  const trainers = [...new Map(all.map((h) => [h.trainer_id, h.trainer_name])).entries()];
  const byTrainer = (h: MyHomework) => trainerId === null || h.trainer_id === trainerId;
  const pending = data ? data.homeworks.pending.filter(byTrainer) : [];
  const submitted = data ? data.homeworks.submitted.filter(byTrainer) : [];
  const open = (h: MyHomework) => {
    markUserRequest();
    router.push(`/homework/${h.id}`);
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.space4, paddingBottom: spacing.space8 },
      ]}
      refreshControl={<RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />}
    >
      <Text accessibilityRole="header" style={styles.title}>
        레슨
      </Text>
      <SegmentedControl
        options={[
          { key: "homework", label: "숙제" },
          { key: "schedule", label: "일정" },
        ]}
        selectedKey="homework"
        onSelect={(key) => {
          if (key === "schedule") showPreparing("일정 보기");
        }}
      />
      {trainers.length > 0 ? (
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

      {loader.state.status === "loading" ? (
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
