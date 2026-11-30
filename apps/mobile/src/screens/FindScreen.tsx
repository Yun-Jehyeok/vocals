// S-20 트레이너 찾기(찾기 탭, MKT-01~05, MKT-07, MKT-08, design S-20).
// 목록 트레이너(approved·listed)만. 필터: 지역(시·군·구 하나, 시·도 "전체" 가능) · 장르(여러 개면 하나라도 맞으면) ·
// 가격대(가장 싼 1회당 가격, 정확한 값) — [적용]을 눌러야 바뀐다. 정렬은 고르면 바로 바뀐다(2026-11-22 결정 #54).
// 규칙(1회당 가격·구간·정렬·후기 수)은 packages/shared 함수를 쓴다.
import type { PriceBand, TrainerSort } from "@vocals/shared";
import { PRICE_BANDS, TRAINER_SORTS, matchesPriceBand, sortTrainers } from "@vocals/shared";
import { useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import type { ScrollViewInstance } from "react-native";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth/AuthProvider";
import { BottomSheet, RadioRow } from "../components/BottomSheet";
import { Button } from "../components/Button";
import { FilterChip } from "../components/Chips";
import { Icon } from "../components/Icon";
import { Avatar } from "../components/Media";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import type { TrainerListData, TrainerListItemData } from "../data/student";
import { loadTrainerList } from "../data/student";
import { initials, regionLabel, shortSido, won } from "../lib/format";
import { markUserRequest } from "../lib/loadingClock";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";

interface RegionChoice {
  sido: string;
  /** null이면 그 시·도 전체 */
  regionId: number | null;
}

interface Filters {
  region: RegionChoice | null;
  genreIds: number[];
  band: PriceBand;
}

const ALL_BAND = PRICE_BANDS[0];
const EMPTY_FILTERS: Filters = { region: null, genreIds: [], band: ALL_BAND };

type SheetKind = "region" | "genre" | "price" | "sort" | null;

export function FindScreen() {
  const { client } = useAuth();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const scroll = useRef<ScrollViewInstance>(null);
  const loader = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      return loadTrainerList(client);
    },
    String(Boolean(client)),
  );
  const showSkeleton = useSkeleton(loader.state);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<TrainerSort>(TRAINER_SORTS[0]);
  const [sheet, setSheet] = useState<SheetKind>(null);

  const data = loader.state.status === "ready" ? loader.state.data : null;
  const filtering =
    filters.region !== null || filters.genreIds.length > 0 || filters.band.key !== ALL_BAND.key;

  const visible = useMemo(() => {
    if (!data) return [];
    const matched = data.trainers.filter((t) => matches(t, filters, data));
    return sortTrainers(matched, sort);
  }, [data, filters, sort]);

  // 필터·정렬을 바꾸면 목록을 맨 위로 올린다(design 5장)
  const applyFilters = (next: Filters) => {
    setFilters(next);
    setSheet(null);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const applySort = (next: TrainerSort) => {
    setSort(next);
    setSheet(null);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const regionText = data && filters.region ? regionChoiceLabel(filters.region, data) : null;
  const genreText =
    data && filters.genreIds.length > 0 ? genreChoiceLabel(filters.genreIds, data) : null;

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={scroll}
        stickyHeaderIndices={[1]}
        contentContainerStyle={{ paddingBottom: spacing.space8 }}
        refreshControl={
          <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
        }
      >
        <View style={[styles.titleBlock, { paddingTop: insets.top + spacing.space4 }]}>
          <Text accessibilityRole="header" style={styles.title}>
            트레이너 찾기
          </Text>
        </View>

        <View style={styles.sticky}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            <FilterChip
              label={regionText ? `지역 · ${regionText}` : "지역"}
              selected={regionText !== null}
              opensSheet
              onPress={() => setSheet("region")}
            />
            <FilterChip
              label={genreText ? `장르 · ${genreText}` : "장르"}
              selected={genreText !== null}
              opensSheet
              onPress={() => setSheet("genre")}
            />
            <FilterChip
              label={
                filters.band.key !== ALL_BAND.key ? `가격대 · ${filters.band.label}` : "가격대"
              }
              selected={filters.band.key !== ALL_BAND.key}
              opensSheet
              onPress={() => setSheet("price")}
            />
          </ScrollView>
          <View style={styles.resultRow}>
            <View style={styles.resultLeft}>
              {data ? (
                <Text style={styles.resultCount}>{`트레이너 ${visible.length}명`}</Text>
              ) : null}
              {filtering ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={12}
                  onPress={() => applyFilters(EMPTY_FILTERS)}
                >
                  <Text style={styles.reset}>초기화</Text>
                </Pressable>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`정렬: ${sort.label}`}
              onPress={() => setSheet("sort")}
              style={({ pressed }) => [styles.sortSelect, pressed && styles.pressed]}
            >
              <Icon name="list" size={18} color={colors.ink} />
              <Text style={styles.sortLabel}>{sort.label}</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.list}>
          {loader.state.status === "loading" ? (
            showSkeleton ? (
              <ListSkeleton />
            ) : null
          ) : loader.state.status === "error" ? (
            <StateView
              icon="alert-circle"
              tone="danger"
              title="트레이너 목록을 불러오지 못했어요"
              description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
            >
              <Button label="다시 시도" onPress={loader.reload} />
            </StateView>
          ) : loader.state.data.trainers.length === 0 ? (
            <StateView
              icon="inbox"
              title="아직 등록된 트레이너가 없어요"
              description="트레이너가 늘어나면 여기에서 찾을 수 있어요."
            />
          ) : visible.length === 0 ? (
            <StateView
              icon="inbox"
              title="조건에 맞는 트레이너가 없어요"
              description="지역이나 장르를 바꿔 다시 찾아보세요."
            >
              <Button
                label="필터 초기화"
                variant="secondary"
                onPress={() => applyFilters(EMPTY_FILTERS)}
              />
            </StateView>
          ) : (
            visible.map((trainer) => (
              <TrainerListItem
                key={trainer.user_id}
                trainer={trainer}
                onPress={() => {
                  markUserRequest();
                  router.push(`/trainer/${trainer.user_id}`);
                }}
              />
            ))
          )}
        </View>
      </ScrollView>

      {data ? (
        <>
          <RegionSheet
            visible={sheet === "region"}
            data={data}
            applied={filters.region}
            onClose={() => setSheet(null)}
            onApply={(region) => applyFilters({ ...filters, region })}
          />
          <GenreSheet
            visible={sheet === "genre"}
            data={data}
            applied={filters.genreIds}
            onClose={() => setSheet(null)}
            onApply={(genreIds) => applyFilters({ ...filters, genreIds })}
          />
          <PriceSheet
            visible={sheet === "price"}
            applied={filters.band}
            onClose={() => setSheet(null)}
            onApply={(band) => applyFilters({ ...filters, band })}
          />
        </>
      ) : null}
      <BottomSheet visible={sheet === "sort"} title="정렬" onClose={() => setSheet(null)}>
        {TRAINER_SORTS.map((option) => (
          <RadioRow
            key={option.key}
            label={option.label}
            selected={option.key === sort.key}
            onPress={() => applySort(option)}
          />
        ))}
      </BottomSheet>
    </View>
  );
}

function matches(trainer: TrainerListItemData, filters: Filters, data: TrainerListData): boolean {
  if (filters.region) {
    if (filters.region.regionId !== null) {
      if (trainer.region_id !== filters.region.regionId) return false;
    } else {
      const region = data.regions.find((r) => r.id === trainer.region_id);
      if (!region || region.sido !== filters.region.sido) return false;
    }
  }
  if (filters.genreIds.length > 0 && !filters.genreIds.some((g) => trainer.genre_ids.includes(g))) {
    return false;
  }
  return matchesPriceBand(trainer.cheapest, filters.band);
}

function regionChoiceLabel(choice: RegionChoice, data: TrainerListData): string {
  if (choice.regionId === null) return `${shortSido(choice.sido)} 전체`;
  return regionLabel(data.regions.find((r) => r.id === choice.regionId));
}

function genreChoiceLabel(ids: number[], data: TrainerListData): string {
  const names = data.genres.filter((g) => ids.includes(g.id)).map((g) => g.name);
  return names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : (names[0] ?? "");
}

function TrainerListItem({
  trainer,
  onPress,
}: {
  trainer: TrainerListItemData;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
    >
      <Avatar
        imageUrl={trainer.profile_image_url}
        text={initials(trainer.display_name, "end")}
        size={56}
      />
      <View style={styles.itemMain}>
        <View style={styles.nameLine}>
          <Text style={styles.name}>{trainer.display_name}</Text>
          <Text style={styles.meta}>{`후기 ${trainer.review_count}개`}</Text>
        </View>
        {trainer.region ? <Text style={styles.meta}>{regionLabel(trainer.region)}</Text> : null}
        {trainer.genre_names.length > 0 ? (
          <View style={styles.genres}>
            {trainer.genre_names.map((name) => (
              <Text key={name} style={styles.genre}>
                {name}
              </Text>
            ))}
          </View>
        ) : null}
        {trainer.cheapest !== null ? (
          <Text style={styles.price}>{`1회 ${won(trainer.cheapest)}원부터`}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function ListSkeleton() {
  return (
    <Skeleton>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.item}>
          <SkeletonBlock width={56} height={56} radius={radii.radiusFull} />
          <View style={styles.itemMain}>
            <SkeletonBlock width="50%" height={20} />
            <SkeletonBlock width="35%" height={16} />
            <SkeletonBlock width="60%" height={20} />
          </View>
        </View>
      ))}
    </Skeleton>
  );
}

// ---------------------------------------------------------------------------
// 시트
// ---------------------------------------------------------------------------

function RegionSheet({
  visible,
  data,
  applied,
  onClose,
  onApply,
}: {
  visible: boolean;
  data: TrainerListData;
  applied: RegionChoice | null;
  onClose: () => void;
  onApply: (choice: RegionChoice | null) => void;
}) {
  const sidos = [...new Set(data.regions.map((r) => r.sido))];
  const [viewSido, setViewSido] = useState<string | null>(null);
  const [draft, setDraft] = useState<RegionChoice | null | undefined>(undefined);
  const choice = draft === undefined ? applied : draft;
  const shownSido = viewSido ?? choice?.sido ?? sidos[0] ?? "";
  const close = () => {
    setDraft(undefined);
    setViewSido(null);
    onClose();
  };
  return (
    <BottomSheet
      visible={visible}
      title="지역"
      onClose={close}
      footer={{
        onReset: () => setDraft(null),
        onApply: () => {
          onApply(choice);
          setDraft(undefined);
          setViewSido(null);
        },
      }}
    >
      <View style={styles.regionColumns}>
        <View style={styles.regionColumn}>
          {sidos.map((sido) => (
            <Pressable
              key={sido}
              accessibilityRole="button"
              accessibilityState={{ selected: sido === shownSido }}
              onPress={() => setViewSido(sido)}
              style={[styles.regionRow, sido === shownSido && styles.regionRowOn]}
            >
              <Text style={[styles.regionText, sido === shownSido && styles.regionTextOn]}>
                {shortSido(sido)}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.regionColumn}>
          <RadioRow
            label="전체"
            selected={choice?.sido === shownSido && choice.regionId === null}
            onPress={() => setDraft({ sido: shownSido, regionId: null })}
          />
          {data.regions
            .filter((r) => r.sido === shownSido)
            .map((r) => (
              <RadioRow
                key={r.id}
                label={r.sigungu}
                selected={choice?.regionId === r.id}
                onPress={() => setDraft({ sido: r.sido, regionId: r.id })}
              />
            ))}
        </View>
      </View>
      <Text style={styles.hint}>시·군·구 하나를 골라요.</Text>
    </BottomSheet>
  );
}

function GenreSheet({
  visible,
  data,
  applied,
  onClose,
  onApply,
}: {
  visible: boolean;
  data: TrainerListData;
  applied: number[];
  onClose: () => void;
  onApply: (ids: number[]) => void;
}) {
  const [draft, setDraft] = useState<number[] | null>(null);
  const chosen = draft ?? applied;
  const toggle = (id: number) =>
    setDraft(chosen.includes(id) ? chosen.filter((g) => g !== id) : [...chosen, id]);
  return (
    <BottomSheet
      visible={visible}
      title="장르"
      onClose={() => {
        setDraft(null);
        onClose();
      }}
      footer={{
        onReset: () => setDraft([]),
        onApply: () => {
          onApply(chosen);
          setDraft(null);
        },
      }}
    >
      <View style={styles.genreChips}>
        {data.genres.map((g) => (
          <FilterChip
            key={g.id}
            label={g.name}
            selected={chosen.includes(g.id)}
            onPress={() => toggle(g.id)}
          />
        ))}
      </View>
      <Text style={styles.hint}>여러 개를 고를 수 있어요.</Text>
    </BottomSheet>
  );
}

function PriceSheet({
  visible,
  applied,
  onClose,
  onApply,
}: {
  visible: boolean;
  applied: PriceBand;
  onClose: () => void;
  onApply: (band: PriceBand) => void;
}) {
  const [draft, setDraft] = useState<PriceBand | null>(null);
  const chosen = draft ?? applied;
  return (
    <BottomSheet
      visible={visible}
      title="가격대"
      onClose={() => {
        setDraft(null);
        onClose();
      }}
      footer={{
        onReset: () => setDraft(ALL_BAND),
        onApply: () => {
          onApply(chosen);
          setDraft(null);
        },
      }}
    >
      <Text style={styles.hint}>1회당 가격 기준</Text>
      {PRICE_BANDS.map((band) => (
        <RadioRow
          key={band.key}
          label={band.label}
          selected={band.key === chosen.key}
          onPress={() => setDraft(band)}
        />
      ))}
      <Text style={styles.hint}>1회당 가격 중 가장 싼 값으로 찾아요.</Text>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  pressed: { opacity: 0.85 },
  titleBlock: { paddingHorizontal: spacing.screenX, paddingBottom: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  sticky: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.line },
  chips: {
    gap: spacing.space2,
    paddingHorizontal: spacing.screenX,
    paddingVertical: spacing.space2,
  },
  resultRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: spacing.screenX,
    paddingRight: spacing.space3,
  },
  resultLeft: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  resultCount: { ...typography.label, color: colors.inkMuted },
  reset: { ...typography.label, color: colors.primary },
  sortSelect: {
    minHeight: sizes.touchMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space1,
    paddingHorizontal: spacing.space2,
  },
  sortLabel: { ...typography.label, color: colors.ink },
  list: { paddingTop: spacing.space2 },
  item: {
    flexDirection: "row",
    gap: spacing.space3,
    padding: spacing.space4,
    paddingHorizontal: spacing.screenX,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  itemMain: { flex: 1, gap: spacing.space1 },
  nameLine: { flexDirection: "row", alignItems: "center", gap: spacing.space2, flexWrap: "wrap" },
  name: { ...typography.bodyStrong, color: colors.ink },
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
  price: { ...typography.bodyStrong, color: colors.primaryPressed },
  hint: { ...typography.caption, color: colors.inkMuted },
  regionColumns: { flexDirection: "row", gap: spacing.space4 },
  regionColumn: { flex: 1 },
  regionRow: {
    minHeight: 56,
    justifyContent: "center",
    paddingHorizontal: spacing.space3,
    borderRadius: radii.radiusMd,
  },
  regionRowOn: { backgroundColor: colors.primarySoft },
  regionText: { ...typography.body, color: colors.ink },
  regionTextOn: { ...withWeight(typography.body, "700"), color: colors.primaryPressed },
  genreChips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.space2 },
});
