// C-01 링크 진입 → S-01(#81, TRN-02, PLT-02, PLT-07, AUTH-02, NFR-05 파일럿 예외, 팀장 결정 2026-12-11 (2)~(4)).
// vocals://t/<link_slug>(Expo Go exps://…/--/t/<link_slug>)는 /t/[slug]로 열리고, 로그인과 관계없이 이 화면이 연다.
// - 트레이너·운영자 계정: S-01로 가지 않고 그 역할의 첫 화면으로 바꿔 넣은 뒤 "학생 계정에서만 열 수 있어요"(design C-01)
// - 볼 수 없는 트레이너(없음·승인 전·거절·정지·탈퇴): '볼 수 없음'
// - approved·is_pilot: 레슨 상품 대신 [문의하기] [시작하기]. 파일럿이 아니면 일반 S-01
// [시작하기]: 학생이면 join-trainer-link → S-03(이미 수강 중이면 S-04 + 토스트), 실패하면 InlineAlert + [다시 시도].
// 로그인 전·가입 전이면 링크를 메모리에 두고 C-02로 간다. 로그인(·C-05 가입) 뒤 이 화면이 다시 열리면 누르지 않아도 합류한다.
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useAccount } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { StateView } from "../components/StateView";
import { useToast } from "../components/Toast";
import { loadTrainerProfile } from "../data/student";
import type { TrainerProfileData } from "../data/student";
import { findLinkTrainer, joinTrainerLink } from "../data/trainerLink";
import { markUserRequest } from "../lib/loadingClock";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { PILOT_STARTED_PATH, resetTo, useLinkJoin } from "../link/LinkJoin";
import { colors } from "../theme";
import { Profile, ProfileSkeleton } from "./TrainerProfileScreen";

const STUDENT_HOME = "/home";

/** design C-01 학생 계정 전용: 기기 기본 알림창, 버튼 [확인] 하나 */
export function showStudentOnly() {
  Alert.alert(
    "학생 계정에서만 열 수 있어요",
    "트레이너 프로필 링크는 학생이 수강을 시작할 때 쓰는 링크예요. 지금 계정의 첫 화면으로 돌아왔어요.",
    [{ text: "확인" }],
  );
}

type Viewer = "wait" | "student" | "guest" | "other";

/** 지금 계정으로 링크를 어떻게 여는가. guest: 로그인 전·가입 전(users 행 없음)·내 정보 조회 실패 */
function useViewer(): { viewer: Viewer; landing: string | null } {
  const { state: auth } = useAuth();
  const { account } = useAccount();
  if (auth.status === "loading") return { viewer: "wait", landing: null };
  if (auth.status !== "signedIn") return { viewer: "guest", landing: null };
  if (account.status === "idle" || account.status === "loading") {
    return { viewer: "wait", landing: null };
  }
  if (account.status === "error") return { viewer: "guest", landing: null };
  if (account.landing === "S-04" || account.landing === "S-05") {
    return { viewer: "student", landing: account.landing };
  }
  if (account.me === null) return { viewer: "guest", landing: account.landing };
  return { viewer: "other", landing: account.landing };
}

export function LinkEntryScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const { viewer, landing } = useViewer();
  const { pending, setPending } = useLinkJoin();
  const notified = useRef(false);

  // 트레이너·운영자 계정(AUTH-02, design C-01): 역할 첫 화면으로 바꿔 넣고 안내한다. 합류하지 않는다
  useEffect(() => {
    if (viewer !== "other" || notified.current) return;
    notified.current = true;
    if (pending !== null) setPending(null);
    resetTo(router, (landing === "T-06" ? "/trainer-home" : "/") as Href);
    showStudentOnly();
  }, [viewer, landing, pending, setPending, router]);

  const back = () => (router.canGoBack() ? router.back() : resetTo(router, "/"));

  return (
    <View style={styles.screen}>
      <AppBar title="트레이너 프로필" onBack={back} />
      {viewer === "wait" || viewer === "other" ? null : (
        <LinkProfile slug={slug} student={viewer === "student"} />
      )}
    </View>
  );
}

function LinkProfile({ slug, student }: { slug: string; student: boolean }) {
  const { client } = useAuth();
  const { refresh } = useAccount();
  const { pending, setPending, setJoined } = useLinkJoin();
  const { showToast } = useToast();
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "joining" | "failed">("idle");
  const loader = useLoader(
    async (): Promise<{ profile: TrainerProfileData; pilot: boolean } | null> => {
      if (!client) throw new Error("no client");
      const trainer = await findLinkTrainer(client, slug);
      if (trainer.kind === "unavailable") return null;
      const profile = await loadTrainerProfile(client, trainer.trainerId);
      return profile ? { profile, pilot: trainer.kind === "pilot" } : null;
    },
    `${Boolean(client)}:${slug}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const data = loader.state.status === "ready" ? loader.state.data : null;

  const join = useCallback(
    async (profile: TrainerProfileData) => {
      if (!client) return;
      setPhase("joining");
      const result = await joinTrainerLink(client, slug);
      if (result === "failed") {
        setPhase("failed");
        return;
      }
      // 내 수강 관계를 다시 읽는다(S-05 → S-04). 화면은 바로 바꿔 넣는다
      refresh();
      if (result === "created") {
        setJoined({ name: profile.display_name, imageUrl: profile.profile_image_url });
        resetTo(router, PILOT_STARTED_PATH as Href);
      } else {
        resetTo(router, STUDENT_HOME as Href);
        showToast("이미 수강 중인 트레이너예요");
      }
    },
    [client, slug, refresh, setJoined, router, showToast],
  );

  // 로그인·가입 뒤 돌아왔을 때: 다시 누르지 않아도 합류한다(팀장 결정 (4)). 파일럿이 아니거나 볼 수 없으면 링크를 버린다
  useEffect(() => {
    if (pending !== slug || loader.state.status !== "ready") return;
    const ready = loader.state.data;
    if (!ready || !ready.pilot) {
      setPending(null);
      return;
    }
    if (!student) return;
    setPending(null);
    // 합류 요청은 효과 밖(다음 마이크로태스크)에서 시작한다(렌더 중 연쇄 갱신을 피한다)
    void Promise.resolve().then(() => join(ready.profile));
  }, [pending, slug, loader.state, student, setPending, join]);

  const onStart = () => {
    if (!data || phase === "joining") return;
    markUserRequest();
    if (!student) {
      // C-02(로그인 전) 또는 C-05(가입 전)로. 링크는 메모리에만 둔다
      setPending(slug);
      router.dismissTo("/");
      return;
    }
    void join(data.profile);
  };

  if (loader.state.status === "loading") return showSkeleton ? <ProfileSkeleton /> : null;
  if (loader.state.status === "error") {
    return (
      <StateView
        icon="alert-circle"
        tone="danger"
        title="프로필을 불러오지 못했어요"
        description="인터넷 연결을 확인하고 다시 시도해 주세요."
      >
        <Button label="다시 시도" onPress={loader.reload} />
      </StateView>
    );
  }
  if (!data) {
    return (
      <StateView
        icon="lock"
        title="지금은 볼 수 없는 프로필이에요"
        description="링크가 바뀌었거나 프로필이 공개되지 않은 상태예요."
      >
        <Button label="홈으로" variant="secondary" onPress={() => resetTo(router, "/")} />
      </StateView>
    );
  }
  return <Profile profile={data.profile} pilot={data.pilot ? { phase, onStart } : undefined} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
});
