// S-01 트레이너 프로필(TRN-01, TRN-03, TRN-05~09, REV-03, MKT-05, MKT-08, ADM-02, design S-01).
// 사진·이름·지역·장르·후기 수 → 소개·노래 영상(최대 3) → 소개 → 경력 → 레슨 장소 → 레슨 상품(1:1 / 그룹) → 후기(최신 2개)
// → 하단 고정 [문의하기] [상품 고르기]. 상품 줄·영상·[문의하기]·'후기 n개 모두 보기'는 "준비 중" 안내만(이슈 #63).
// [상품 고르기]는 레슨 상품 섹션으로 스크롤만 한다(design 5장). 정지·없는 트레이너는 '볼 수 없음'(ADM-02).
import { formatSeoulDot, perSessionPrice } from "@vocals/shared";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { InlineAlert } from "../components/Form";
import { SegmentedControl } from "../components/Chips";
import { Icon } from "../components/Icon";
import { Avatar, VideoCard } from "../components/Media";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import { useAuth } from "../auth/AuthProvider";
import type { ProductData, ReviewData, TrainerProfileData } from "../data/student";
import { loadTrainerProfile } from "../data/student";
import { initials, regionLabel, won } from "../lib/format";
import { showPreparing } from "../lib/preparing";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useGoToTab } from "../navigation/StudentShell";
import { colors, radii, shadows, sizes, spacing, typography } from "../theme";

type LessonTab = "private" | "group";

export function TrainerProfileScreen({ trainerId }: { trainerId: string }) {
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTab();
  const loader = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      return loadTrainerProfile(client, trainerId);
    },
    `${Boolean(client)}:${trainerId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("find"));

  return (
    <View style={styles.screen}>
      <AppBar title="트레이너 프로필" onBack={back} />
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <ProfileSkeleton />
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="프로필을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data === null ? (
        <StateView
          icon="lock"
          title="지금은 볼 수 없는 프로필이에요"
          description="링크가 바뀌었거나 프로필이 공개되지 않은 상태예요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <Profile profile={loader.state.data} />
      )}
    </View>
  );
}

/** 파일럿 링크 진입(#81): 레슨 상품 섹션 대신 하단 [문의하기] [시작하기](design S-01 "[시작하기] 누른 뒤") */
export interface PilotStart {
  phase: "idle" | "joining" | "failed";
  onStart: () => void;
}

export function Profile({
  profile,
  pilot,
}: {
  profile: TrainerProfileData;
  pilot?: PilotStart | undefined;
}) {
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollViewInstance>(null);
  const failed = pilot?.phase === "failed";
  // 실패 안내가 나타나면 맨 위로(InlineAlert 규칙)
  useEffect(() => {
    if (failed) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [failed]);
  const productsY = useRef(0);
  const hasPrivate = profile.products.some((p) => p.lesson_type === "private");
  const [lessonTab, setLessonTab] = useState<LessonTab>(hasPrivate ? "private" : "group");

  return (
    <View style={styles.fill}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content}>
        {failed ? (
          <InlineAlert text="수강을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요." />
        ) : null}
        <View style={styles.header}>
          <Avatar
            imageUrl={profile.profile_image_url}
            text={initials(profile.display_name, "end")}
            size={sizes.avatarLg}
          />
          <View style={styles.headerMain}>
            <Text accessibilityRole="header" style={styles.name}>
              {profile.display_name}
            </Text>
            {profile.region ? <Text style={styles.meta}>{regionLabel(profile.region)}</Text> : null}
            {profile.genre_names.length > 0 ? (
              <View style={styles.genres}>
                {profile.genre_names.map((name) => (
                  <Text key={name} style={styles.genre}>
                    {name}
                  </Text>
                ))}
              </View>
            ) : null}
            <Text style={styles.meta}>{`후기 ${profile.review_count}개`}</Text>
          </View>
        </View>

        <Section title="소개·노래 영상">
          {profile.videos.length === 0 ? (
            <Text style={styles.empty}>아직 올린 영상이 없어요.</Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.videos}
            >
              {profile.videos.map((video, i) => (
                <VideoCard
                  key={video.id}
                  label={`소개 영상 ${i + 1}`}
                  seconds={video.duration_sec}
                  width={240}
                  onPress={() => showPreparing("영상 재생")}
                />
              ))}
            </ScrollView>
          )}
        </Section>

        {profile.bio ? (
          <Section title="소개">
            <Text style={styles.body}>{profile.bio}</Text>
          </Section>
        ) : null}

        {profile.career ? (
          <Section title="경력">
            {profile.career
              .split(/\r?\n/)
              .filter((line) => line.trim().length > 0)
              .map((line, i) => (
                <Text key={`${i}-${line}`} style={styles.body}>
                  {line}
                </Text>
              ))}
          </Section>
        ) : null}

        {profile.lesson_place ? (
          <Section title="레슨 장소">
            <View style={styles.placeLine}>
              <Icon name="map-pin" size={18} color={colors.inkMuted} />
              <Text style={[styles.body, styles.fill]}>{profile.lesson_place}</Text>
            </View>
          </Section>
        ) : null}

        {pilot ? null : (
          <View
            onLayout={(e) => {
              productsY.current = e.nativeEvent.layout.y;
            }}
          >
            <Section title="레슨 상품">
              {profile.products.length === 0 ? (
                <Text style={styles.empty}>
                  아직 등록된 레슨 상품이 없어요. 궁금한 점은 문의해 주세요.
                </Text>
              ) : (
                <Products products={profile.products} tab={lessonTab} onTab={setLessonTab} />
              )}
            </Section>
          </View>
        )}

        <Section
          title="후기"
          action={
            profile.review_count > 0
              ? {
                  label: `${profile.review_count}개 모두 보기`,
                  onPress: () => showPreparing("후기 목록"),
                }
              : undefined
          }
        >
          {profile.reviews.length === 0 ? (
            <Text style={styles.empty}>아직 후기가 없어요.</Text>
          ) : (
            profile.reviews.map((review) => <ReviewCard key={review.id} review={review} />)
          )}
        </Section>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: insets.bottom + spacing.space3 }]}>
        <View style={styles.fill}>
          <Button
            label="문의하기"
            variant="secondary"
            disabled={pilot?.phase === "joining"}
            onPress={() => showPreparing("문의하기")}
          />
        </View>
        {pilot ? (
          <View style={styles.fill}>
            {pilot.phase === "failed" ? (
              <Button label="다시 시도" icon="refresh-cw" onPress={pilot.onStart} />
            ) : (
              <Button
                label={pilot.phase === "joining" ? "시작하는 중…" : "시작하기"}
                busy={pilot.phase === "joining"}
                onPress={pilot.onStart}
              />
            )}
          </View>
        ) : profile.products.length > 0 ? (
          <View style={styles.fill}>
            <Button
              label="상품 고르기"
              onPress={() => scroll.current?.scrollTo({ y: productsY.current, animated: true })}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: { label: string; onPress: () => void } | undefined;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
        {action ? (
          <Pressable accessibilityRole="button" hitSlop={12} onPress={action.onPress}>
            <Text style={styles.sectionAction}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Products({
  products,
  tab,
  onTab,
}: {
  products: ProductData[];
  tab: LessonTab;
  onTab: (tab: LessonTab) => void;
}) {
  const shown = products
    .filter((p) => p.lesson_type === tab)
    // 정기권(회차 적은 순) 다음 일회권
    .sort((a, b) =>
      a.ticket_type === b.ticket_type
        ? a.session_count - b.session_count
        : a.ticket_type === "regular"
          ? -1
          : 1,
    );
  const durations = [...new Set(shown.map((p) => p.duration_min))];
  return (
    <View style={styles.products}>
      <SegmentedControl
        options={[
          { key: "private", label: "1:1 레슨" },
          { key: "group", label: "그룹 레슨" },
        ]}
        selectedKey={tab}
        onSelect={onTab}
      />
      <Text style={styles.meta}>
        {[
          durations.length > 0 ? `레슨 ${durations.map((d) => `${d}분`).join("·")}` : null,
          "유효기간 결제일로부터 1년",
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      {shown.length === 0 ? (
        <Text style={styles.empty}>
          {tab === "group" ? "그룹 레슨 상품이 없어요." : "1:1 레슨 상품이 없어요."}
        </Text>
      ) : (
        <View style={styles.productList}>
          {shown.map((p, i) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              onPress={() => showPreparing("결제 화면")}
              style={({ pressed }) => [
                styles.productRow,
                i > 0 && styles.divider,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.fill}>
                <Text style={styles.productName}>
                  {p.ticket_type === "single" ? "일회권" : `정기권 ${p.session_count}회`}
                </Text>
                <Text style={styles.meta}>
                  {p.ticket_type === "single" ? "1회" : `회당 ${won(perSessionPrice(p))}원`}
                </Text>
              </View>
              <Text style={styles.productPrice}>{`${won(p.price)}원`}</Text>
              <Icon name="chevron-right" color={colors.lineControl} />
            </Pressable>
          ))}
        </View>
      )}
      <Text style={styles.meta}>상품을 누르면 결제 화면으로 이동해요.</Text>
    </View>
  );
}

function ReviewCard({ review }: { review: ReviewData }) {
  return (
    <View style={styles.review}>
      <View style={styles.reviewHeader}>
        <Avatar
          imageUrl={review.profile_image_url}
          text={initials(review.nickname, "start")}
          size={32}
        />
        <Text style={styles.reviewer}>{review.nickname}</Text>
        <Text style={styles.meta}>{formatSeoulDot(review.created_at)}</Text>
      </View>
      <Text style={styles.body}>{review.body}</Text>
      {review.reply ? (
        <View style={styles.reply}>
          <Text style={styles.replyLabel}>트레이너 답글</Text>
          <Text style={styles.body}>{review.reply}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function ProfileSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <View style={styles.header}>
        <SkeletonBlock width={sizes.avatarLg} height={sizes.avatarLg} radius={radii.radiusFull} />
        <View style={styles.headerMain}>
          <SkeletonBlock width="50%" height={30} />
          <SkeletonBlock width="40%" height={18} />
        </View>
      </View>
      {["소개·노래 영상", "소개", "레슨 상품"].map((title) => (
        <View key={title} style={styles.section}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <SkeletonBlock height={96} radius={radii.radiusMd} />
        </View>
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  pressed: { opacity: 0.85 },
  content: { padding: spacing.screenX, gap: spacing.space8, paddingBottom: spacing.space8 },
  header: { flexDirection: "row", gap: spacing.space4, alignItems: "center" },
  headerMain: { flex: 1, gap: spacing.space1 },
  name: { ...typography.title1, color: colors.ink },
  meta: { ...typography.caption, color: colors.inkMuted },
  genres: { flexDirection: "row", flexWrap: "wrap", gap: spacing.space1 },
  genre: {
    ...typography.micro,
    color: colors.inkMuted,
    backgroundColor: colors.neutralSoft,
    borderRadius: radii.radiusSm,
    overflow: "hidden",
    paddingHorizontal: spacing.space2,
    paddingVertical: 2,
  },
  section: { gap: spacing.space3 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: sizes.touchMin,
  },
  sectionTitle: { ...typography.title2, color: colors.ink },
  sectionAction: { ...typography.label, color: colors.primary },
  empty: { ...typography.body, color: colors.inkMuted },
  body: { ...typography.body, color: colors.ink },
  videos: { gap: spacing.space3, paddingRight: spacing.screenX },
  placeLine: { flexDirection: "row", gap: spacing.space2, alignItems: "flex-start" },
  products: { gap: spacing.space3 },
  productList: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    paddingHorizontal: spacing.space4,
  },
  productRow: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  productName: { ...typography.bodyStrong, color: colors.ink },
  productPrice: { ...typography.bodyStrong, color: colors.ink },
  review: {
    gap: spacing.space2,
    paddingBottom: spacing.space4,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  reviewHeader: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  reviewer: { ...typography.bodyStrong, color: colors.ink, flex: 1 },
  reply: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    padding: spacing.space3,
    gap: spacing.space1,
  },
  replyLabel: { ...typography.label, color: colors.inkMuted },
  bottomBar: {
    flexDirection: "row",
    gap: spacing.space3,
    paddingHorizontal: spacing.screenX,
    paddingVertical: spacing.space3,
    backgroundColor: colors.surface,
    ...shadows.shadowBottomBar,
  },
});
