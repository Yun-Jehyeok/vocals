// C-06 알림 목록(#85, NOTI-02, docs/screens.md C-06, docs/design.md 4장 C-06).
// 앱바(뒤로 가기 → S-04) “알림”, 탭바 없음. 내 알림 최신순 30개씩, 아래 끝 가까이(한 화면 높이 안)에서 다음 30개.
// 줄을 누르면 읽음 표시 뒤 이동(S-14·S-16·S-07), 볼 수 없거나 모르는 알림은 “볼 수 없는 알림이에요”.
// 섹션 머리·날짜 구분·지우기·모두 읽음 없음.
// 웹(#193, P5 A): 웹은 푸시가 없다. 목록 위(앱바 아래)에 InfoNote로 알린다(빈 화면·오류·로딩에도 둔다).
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { InfoNote } from "../components/Notice";
import { NotificationRow } from "../components/NotificationRow";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import type { NotificationItem } from "../data/notifications";
import { loadNotifications } from "../data/notifications";
import { notificationWhen } from "../lib/format";
import { markUserRequest } from "../lib/loadingClock";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { STUDENT_HOME_PATH } from "../navigation/StudentShell";
import { useOpenStudentNotification } from "../push/useOpenNotification";
import { colors, radii, sizes, spacing, typography } from "../theme";

type Page = { items: NotificationItem[]; hasMore: boolean };
/** 더 불러온 줄. base는 그 줄을 이어 붙인 첫 쪽(다시 읽으면 버린다) */
type More = {
  base: Page;
  items: NotificationItem[];
  hasMore: boolean;
  status: "idle" | "loading" | "error";
};

export function NotificationsScreen() {
  const { client } = useAuth();
  const student = useStudent();
  const userId = student?.me.id ?? null;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const open = useOpenStudentNotification();
  const loader = useLoader(
    async (): Promise<Page> => {
      if (!client || !userId) throw new Error("no client");
      return loadNotifications(client, userId, 0);
    },
    `${Boolean(client)}:${userId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const [more, setMore] = useState<More | null>(null);
  /** 이 화면에서 누른 줄(읽음으로 보인다) */
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  const opening = useRef(false);

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace(STUDENT_HOME_PATH as Href);
  };

  const first = loader.state.status === "ready" ? loader.state.data : null;
  const current = more && first && more.base === first ? more : null;
  const items = first ? [...first.items, ...(current?.items ?? [])] : [];
  const hasMore = current ? current.hasMore : (first?.hasMore ?? false);
  const moreStatus = current?.status ?? "idle";

  const loadMore = useCallback(async () => {
    if (!client || !userId || !first || !hasMore || moreStatus === "loading") return;
    const base = first;
    const loaded = current?.items ?? [];
    const offset = base.items.length + loaded.length;
    setMore({ base, items: loaded, hasMore: true, status: "loading" });
    try {
      const page = await loadNotifications(client, userId, offset);
      const seen = new Set([...base.items, ...loaded].map((n) => n.id));
      setMore({
        base,
        items: [...loaded, ...page.items.filter((n) => !seen.has(n.id))],
        hasMore: page.hasMore,
        status: "idle",
      });
    } catch {
      setMore({ base, items: loaded, hasMore: true, status: "error" });
    }
  }, [client, userId, first, current, hasMore, moreStatus]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const toEnd = contentSize.height - layoutMeasurement.height - contentOffset.y;
    // 아래 끝까지 한 화면 높이 안이면 다음 30개(design C-06)
    if (toEnd < layoutMeasurement.height && moreStatus === "idle") void loadMore();
  };

  const onPressRow = async (n: NotificationItem) => {
    if (opening.current) return;
    opening.current = true;
    markUserRequest();
    const unread = n.read_at === null && !readIds.has(n.id);
    if (unread) setReadIds((prev) => new Set(prev).add(n.id));
    try {
      await open({
        id: n.id,
        type: n.type,
        payload: n.payload,
        read_at: unread ? null : n.read_at,
      });
    } finally {
      opening.current = false;
    }
  };

  const appBar = (
    <>
      <AppBar title="알림" onBack={back} />
      {Platform.OS === "web" ? (
        <View style={styles.webNote}>
          <InfoNote text="웹에서는 푸시 알림이 오지 않아요. 새 소식은 여기에서 확인해 주세요." />
        </View>
      ) : null}
    </>
  );

  if (loader.state.status === "loading") {
    return (
      <View style={styles.screen}>
        {appBar}
        <ScrollView>{showSkeleton ? <ListSkeleton /> : null}</ScrollView>
      </View>
    );
  }
  if (loader.state.status === "error") {
    return (
      <View style={styles.screen}>
        {appBar}
        <ScrollView
          contentContainerStyle={styles.stateContent}
          refreshControl={
            <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
          }
        >
          <StateView
            icon="alert-circle"
            tone="danger"
            title="알림을 불러오지 못했어요"
            description="인터넷 연결을 확인하고 다시 시도해 주세요."
          >
            <Button label="다시 시도" variant="secondary" onPress={loader.reload} />
          </StateView>
        </ScrollView>
      </View>
    );
  }

  const now = new Date();
  return (
    <View style={styles.screen}>
      {appBar}
      <FlatList
        accessibilityLabel="알림 목록"
        data={items}
        keyExtractor={(n) => n.id}
        renderItem={({ item, index }) => (
          <NotificationRow
            type={item.type}
            unread={item.read_at === null && !readIds.has(item.id)}
            when={notificationWhen(item.created_at, now)}
            first={index === 0}
            onPress={() => void onPressRow(item)}
          />
        )}
        style={styles.list}
        contentContainerStyle={[
          items.length > 0 ? styles.listContent : styles.stateContent,
          { paddingBottom: insets.bottom },
        ]}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onEndReached={() => {
          if (moreStatus === "idle") void loadMore();
        }}
        onEndReachedThreshold={1}
        refreshControl={
          <RefreshControl
            refreshing={loader.refreshing}
            onRefresh={() => {
              setMore(null);
              setReadIds(new Set());
              return loader.refresh();
            }}
          />
        }
        ListEmptyComponent={
          <StateView
            icon="bell"
            title="알림이 없어요"
            description="새 숙제, 피드백, 레슨 일정 소식이 오면 여기에 모여요."
          />
        }
        ListFooterComponent={
          moreStatus === "loading" ? (
            <MoreLoading />
          ) : moreStatus === "error" ? (
            <MoreError onRetry={() => void loadMore()} />
          ) : undefined
        }
      />
    </View>
  );
}

function MoreLoading() {
  return (
    <View accessible accessibilityRole="progressbar" style={styles.footer}>
      <ActivityIndicator size="small" color={colors.inkMuted} />
      <Text style={styles.footerText}>더 불러오는 중</Text>
    </View>
  );
}

function MoreError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.footer}>
      <Icon name="alert-circle" size={16} color={colors.dangerInk} />
      <Text accessibilityRole="alert" style={styles.footerError}>
        더 불러오지 못했어요
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRetry}
        hitSlop={8}
        style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
      >
        <Text style={styles.retryText}>다시 시도</Text>
      </Pressable>
    </View>
  );
}

/** 줄 6개 스켈레톤(원 40 + 막대 70%·45%) */
function ListSkeleton() {
  return (
    <Skeleton style={styles.listContent}>
      {Array.from({ length: 6 }, (_, i) => (
        <View key={i} style={[styles.skeletonRow, i > 0 && styles.skeletonDivider]}>
          <SkeletonBlock width={40} height={40} radius={radii.radiusFull} />
          <View style={styles.skeletonMain}>
            <SkeletonBlock width="70%" height={16} />
            <SkeletonBlock width="45%" height={12} />
          </View>
        </View>
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  webNote: { paddingHorizontal: spacing.screenX, paddingVertical: spacing.space3 },
  list: { flex: 1 },
  listContent: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  stateContent: { flexGrow: 1, paddingHorizontal: spacing.screenX },
  footer: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space2,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingHorizontal: spacing.screenX,
  },
  footerText: { ...typography.caption, color: colors.inkMuted },
  footerError: { ...typography.caption, color: colors.dangerInk },
  retry: { minHeight: sizes.touchMin, justifyContent: "center", paddingHorizontal: spacing.space2 },
  retryText: { ...typography.label, color: colors.primary },
  pressed: { opacity: 0.85 },
  skeletonRow: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.screenX,
  },
  skeletonDivider: { borderTopWidth: 1, borderTopColor: colors.line },
  skeletonMain: { flex: 1, gap: spacing.space2 },
});
