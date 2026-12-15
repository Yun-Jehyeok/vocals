// 로그인 뒤 갈 화면(AUTH-02, docs/screens.md 1장, #63 결정 1).
// 로그인되면 내 users 행을 읽고, 학생이면 수강 관계(enrollments) 수를, 트레이너면 내 trainer_profiles의
// 승인 상태·프로필 이름을 읽는다(2026-12-08 결정 3). 판정은 packages/shared landingScreen.
// users 조회가 실패하면 가입 화면(C-04)으로 보내지 않고 오류 상태가 된다(C3, #79 AUTH-05: 승인 상태를 못 읽으면 T-02·C-04·T-06이 아니라 오류).
// 승인 전·거절 트레이너는 T-02(#79 B3)로 가고, T-02·T-03은 trainerApproval·trainerAppliedAt을 쓴다.
import type { LandingScreen, TrainerApprovalStatus, UserRole, UserStatus } from "@vocals/shared";
import { landingScreen } from "@vocals/shared";
import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "../auth/AuthProvider";

export interface Me {
  id: string;
  role: UserRole;
  status: UserStatus;
  nickname: string;
  profile_image_url: string | null;
}

export type AccountState =
  /** 로그인 안 됨·설정 없음 */
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | {
      status: "ready";
      landing: LandingScreen;
      me: Me | null;
      enrollmentCount: number;
      /** 트레이너면 trainer_profiles.display_name(인사말, design 5장 "트레이너는 프로필 이름") */
      trainerName: string | null;
      /** 트레이너면 trainer_profiles.approval_status(프로필이 없으면 null) */
      trainerApproval: TrainerApprovalStatus | null;
      /** 트레이너면 가입 신청 시각(trainer_profiles.created_at, T-02 “12월 10일에 신청했어요.”) */
      trainerAppliedAt: string | null;
    };

interface AccountContextValue {
  account: AccountState;
  /** 다시 읽는다(오류 뒤 [다시 시도]) */
  reload: () => void;
  /**
   * 화면을 바꾸지 않고 다시 읽는다(#81 합류 뒤 수강 관계 수). 읽는 동안 이전 값을 그대로 두므로
   * 학생 화면이 '불러오는 중'으로 내려가지 않는다. 실패하면 오류 상태가 된다.
   */
  refresh: () => void;
  /**
   * 내 정보 화면(S-19·T-23, #142)이 돌아올 때 쓰는 조용한 다시 읽기. refresh처럼 읽는 동안 이전 값을 두고,
   * 실패해도 이전 값을 그대로 둔다(오류 상태로 바꾸지 않아 역할 화면 틀이 첫 화면 오류로 가지 않는다).
   * 실패는 revalidateFailed로만 알린다(design S-19 오류: 머리 자리 한 줄).
   */
  revalidate: () => void;
  /** 마지막 revalidate가 실패해 이전 값을 보이는 중. 다음 읽기가 끝나면(성공·다른 읽기) 꺼진다 */
  revalidateFailed: boolean;
}

const AccountContext = createContext<AccountContextValue | null>(null);

type Resolved = Exclude<AccountState, { status: "idle" } | { status: "loading" }>;

export function AccountProvider({ children }: { children: ReactNode }) {
  const { state: auth, client } = useAuth();
  const userId = auth.status === "signedIn" ? auth.userId : null;
  // 결과는 그 결과를 만든 사용자·요청 번호와 함께 둔다. 다른 사용자로 바뀌면 이전 결과를 쓰지 않는다.
  const [result, setResult] = useState<{ userId: string; request: number; value: Resolved } | null>(
    null,
  );
  const [request, setRequest] = useState(0);
  // 지금 요청이 조용한 다시 읽기(refresh)인지. 다시 읽는 동안 이전 결과를 버리지 않는다
  const [quiet, setQuiet] = useState(false);
  const quietRef = useRef(false);
  // 지금 요청이 revalidate인지(실패해도 이전 결과를 둔다)
  const keepRef = useRef(false);
  const [revalidateFailed, setRevalidateFailed] = useState(false);
  const latest = useRef(0);
  // 로그아웃하면 조용한 다시 읽기 중이었어도 이전 결과를 버린다(렌더 중 상태 맞추기)
  const [seenUserId, setSeenUserId] = useState(userId);
  if (seenUserId !== userId) {
    setSeenUserId(userId);
    if (!userId) {
      setQuiet(false);
      setRevalidateFailed(false);
      setResult(null);
    }
  }

  useEffect(() => {
    if (!client || !userId) {
      quietRef.current = false;
      keepRef.current = false;
      return;
    }
    const current = ++latest.current;
    const keepOnError = keepRef.current;
    let active = true;
    const finish = (value: Resolved) => {
      if (active && current === latest.current) {
        quietRef.current = false;
        keepRef.current = false;
        setQuiet(false);
        if (value.status === "error" && keepOnError) {
          // revalidate 실패: 같은 사용자의 이전 결과를 이번 요청의 결과로 둔다(#142 S-19 오류)
          setResult((prev) =>
            prev && prev.userId === userId
              ? { userId, request, value: prev.value }
              : { userId, request, value },
          );
          setRevalidateFailed(true);
          return;
        }
        setRevalidateFailed(false);
        setResult({ userId, request, value });
      }
    };
    void (async () => {
      try {
        const users = await client
          .from("users")
          .select("id, role, status, nickname, profile_image_url")
          .eq("id", userId)
          .maybeSingle();
        if (users.error) return finish({ status: "error" });
        const me = (users.data as Me | null) ?? null;
        let enrollmentCount = 0;
        let trainerApproval: TrainerApprovalStatus | null = null;
        let trainerName: string | null = null;
        let trainerAppliedAt: string | null = null;
        if (me && me.role === "student" && me.status === "active") {
          const enrollments = await client
            .from("enrollments")
            .select("id", { count: "exact", head: true })
            .eq("student_id", userId);
          if (enrollments.error) return finish({ status: "error" });
          enrollmentCount = enrollments.count ?? 0;
        }
        if (me && me.role === "trainer" && me.status === "active") {
          const profile = await client
            .from("trainer_profiles")
            .select("approval_status, display_name, created_at")
            .eq("user_id", userId)
            .maybeSingle();
          if (profile.error) return finish({ status: "error" });
          const row = profile.data as {
            approval_status: TrainerApprovalStatus;
            display_name: string | null;
            created_at: string;
          } | null;
          trainerApproval = row?.approval_status ?? null;
          trainerName = row?.display_name ?? null;
          trainerAppliedAt = row?.created_at ?? null;
        }
        finish({
          status: "ready",
          me,
          enrollmentCount,
          trainerName,
          trainerApproval,
          trainerAppliedAt,
          landing: landingScreen({ hasSession: true, user: me, enrollmentCount, trainerApproval }),
        });
      } catch {
        finish({ status: "error" });
      }
    })();
    return () => {
      active = false;
      // 로그아웃·다시 시도·다른 사용자: 이전 결과를 버린다(같은 사용자로 다시 로그인해도 새로 읽는다).
      // 조용한 다시 읽기(refresh)만 이전 결과를 남긴다(다른 사용자의 결과는 account가 쓰지 않는다).
      if (!quietRef.current) {
        quietRef.current = false;
        setResult(null);
      }
    };
  }, [client, userId, request]);

  const reload = useCallback(() => {
    quietRef.current = false;
    keepRef.current = false;
    setQuiet(false);
    setRequest((n) => n + 1);
  }, []);
  const refresh = useCallback(() => {
    quietRef.current = true;
    keepRef.current = false;
    setQuiet(true);
    setRequest((n) => n + 1);
  }, []);
  const revalidate = useCallback(() => {
    quietRef.current = true;
    keepRef.current = true;
    setQuiet(true);
    setRequest((n) => n + 1);
  }, []);

  const account = useMemo<AccountState>(() => {
    if (!userId) return { status: "idle" };
    if (!result || result.userId !== userId) return { status: "loading" };
    if (result.request !== request) return quiet ? result.value : { status: "loading" };
    return result.value;
  }, [userId, result, request, quiet]);

  const value = useMemo(
    () => ({ account, reload, refresh, revalidate, revalidateFailed }),
    [account, reload, refresh, revalidate, revalidateFailed],
  );
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const value = useContext(AccountContext);
  if (!value) throw new Error("AccountProvider 안에서 써야 합니다");
  return value;
}

/** 트레이너 화면에서 쓰는 내 정보. 트레이너 화면은 landing이 T-06일 때만 열린다 */
export function useTrainer(): { me: Me; name: string } | null {
  const { account } = useAccount();
  if (account.status !== "ready" || !account.me || account.landing !== "T-06") return null;
  return { me: account.me, name: account.trainerName ?? account.me.nickname };
}

/** 학생 화면에서 쓰는 내 정보. 학생 화면은 landing이 S-04·S-05일 때만 열린다 */
export function useStudent(): { me: Me; enrollmentCount: number; reload: () => void } | null {
  const { account, reload } = useAccount();
  if (account.status !== "ready" || !account.me) return null;
  if (account.landing !== "S-04" && account.landing !== "S-05") return null;
  return { me: account.me, enrollmentCount: account.enrollmentCount, reload };
}

/** 승인 전·거절 트레이너 화면(T-02·T-03, #79)에서 쓰는 내 정보. landing이 T-02·T-02-rejected일 때만 */
export function useTrainerApplicant(): {
  me: Me;
  name: string | null;
  approval: "pending" | "rejected";
  appliedAt: string | null;
  reload: () => void;
} | null {
  const { account, reload } = useAccount();
  if (account.status !== "ready" || !account.me) return null;
  if (account.landing !== "T-02" && account.landing !== "T-02-rejected") return null;
  return {
    me: account.me,
    name: account.trainerName,
    approval: account.landing === "T-02" ? "pending" : "rejected",
    appliedAt: account.trainerAppliedAt,
    reload,
  };
}
