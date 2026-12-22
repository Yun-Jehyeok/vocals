// S-06 수강권 목록(학생, #180, PAY-03, PAY-05, 결정 T2, design S-06). S-19 [수강권]에서 push.
// 앱바 [뒤로 가기] + “수강권”, 탭바·하단 고정 버튼 없음(읽기만). [트레이너 칩(수강권이 있는 트레이너가 둘 이상일 때만)]
// → 듣고 있는 수강권(건수, 진행 중 → 일정 대기, 유효기간 이른 순) → 끝난 수강권(최근에 끝난 순). 한쪽이 비면 그 묶음은 없다.
// 줄(TicketRow)을 누르면 그 수강권 S-07. 줄은 스크롤 안에 바로 그린다(가상 목록 아님).
// 돌아올 때마다(포커스) 다시 읽어 남은 횟수·상태가 바로 맞는다. 쓰기·rpc·서버 함수 호출 없음, 결제 표는 읽지 않는다.
import type { Href } from "expo-router";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useStudent } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { FilterChip } from "../../components/Chips";
import { Card, SectionHeader, useSafeBottomPadding } from "../../components/Layout";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { TicketRow } from "../../components/TicketRow";
import type { MyTicket } from "../../data/tickets";
import { loadMyTickets } from "../../data/tickets";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTab } from "../../navigation/StudentShell";
import { colors, radii, spacing, typography } from "../../theme";
import { ticketPath } from "./paths";

/** 돌아와 포커스를 받으면 조용히 다시 읽는다(처음 열 때는 첫 읽기가 한다) */
export function useRefreshOnFocus(refresh: () => Promise<void>) {
  const firstFocus = useRef(true);
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void latest.current();
    }, []),
  );
}

export function TicketsScreen() {
  const student = useStudent();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTab();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      return loadMyTickets(client, studentId);
    },
    `${Boolean(client)}:${studentId}`,
  );
  useRefreshOnFocus(loader.refresh);
  const showSkeleton = useSkeleton(loader.state);
  const safeBottom = useSafeBottomPadding(spacing.space8);
  const [trainerId, setTrainerId] = useState<string | null>(null);
  const back = () => (router.canGoBack() ? router.back() : goToTab("me"));
  const open = (ticket: MyTicket) => {
    markUserRequest();
    router.push(ticketPath(ticket.id) as Href);
  };

  const data = loader.state.status === "ready" ? loader.state.data : null;
  const trainers = data?.trainers ?? [];
  // 고른 트레이너의 수강권이 다시 읽은 뒤 없어졌으면 전체로 본다
  const selected =
    trainerId !== null && trainers.some((t) => t.id === trainerId) ? trainerId : null;
  const byTrainer = (t: MyTicket) => selected === null || t.trainer_id === selected;
  const current = data ? data.current.filter(byTrainer) : [];
  const ended = data ? data.ended.filter(byTrainer) : [];

  return (
    <View style={styles.screen}>
      <AppBar title="수강권" onBack={back} />
      {loader.state.status === "loading" ? (
        <View style={styles.fill}>{showSkeleton ? <ListSkeleton /> : null}</View>
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="수강권을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" variant="secondary" onPress={loader.reload} />
        </StateView>
      ) : data && data.current.length === 0 && data.ended.length === 0 ? (
        <StateView
          icon="inbox"
          title="아직 수강권이 없어요"
          description="트레이너가 일정을 입력하면 수강권이 생겨요."
        />
      ) : (
        <>
          {trainers.length >= 2 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipBar}
              contentContainerStyle={styles.chips}
            >
              <FilterChip
                label="전체"
                selected={selected === null}
                onPress={() => setTrainerId(null)}
              />
              {trainers.map((t) => (
                <FilterChip
                  key={t.id}
                  label={t.name}
                  selected={selected === t.id}
                  onPress={() => setTrainerId(t.id)}
                />
              ))}
            </ScrollView>
          ) : null}
          <ScrollView
            // 칩을 바꾸면 스크롤은 맨 위(design #180 진입·전환)
            key={selected ?? "all"}
            style={styles.fill}
            contentContainerStyle={[styles.content, safeBottom]}
          >
            {current.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="듣고 있는 수강권" count={current.length} />
                <Card style={styles.listCard}>
                  {current.map((t, i) => (
                    <TicketRow key={t.id} ticket={t} divider={i > 0} onPress={() => open(t)} />
                  ))}
                </Card>
              </View>
            ) : null}
            {ended.length > 0 ? (
              <View style={styles.section}>
                <SectionHeader title="끝난 수강권" />
                <Card style={styles.listCard}>
                  {ended.map((t, i) => (
                    <TicketRow key={t.id} ticket={t} divider={i > 0} onPress={() => open(t)} />
                  ))}
                </Card>
              </View>
            ) : null}
          </ScrollView>
        </>
      )}
    </View>
  );
}

function ListSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>듣고 있는 수강권</Text>
        {[0, 1, 2].map((i) => (
          <SkeletonBlock key={i} height={64} radius={radii.radiusLg} />
        ))}
      </View>
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.screenX, paddingTop: spacing.space4, gap: spacing.space6 },
  chipBar: { flexGrow: 0 },
  chips: { gap: spacing.space2, paddingTop: spacing.space3, paddingHorizontal: spacing.screenX },
  section: { gap: spacing.space3 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  listCard: { paddingVertical: 0, gap: 0 },
});
