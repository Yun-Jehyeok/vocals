// 로그인 뒤 갈 화면(AUTH-02, docs/screens.md 1장, #63 결정 1).
// 로그인되면 내 users 행을 읽고, 학생이면 수강 관계(enrollments) 수를 센다. 판정은 packages/shared landingScreen.
// users 조회가 실패하면 "가입 이어서 하기"로 보내지 않고 오류 상태가 된다(C3).
import type { LandingScreen, UserRole, UserStatus } from "@vocals/shared";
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
    };

interface AccountContextValue {
  account: AccountState;
  /** 다시 읽는다(오류 뒤 [다시 시도]) */
  reload: () => void;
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
  const latest = useRef(0);

  useEffect(() => {
    if (!client || !userId) return;
    const current = ++latest.current;
    let active = true;
    const finish = (value: Resolved) => {
      if (active && current === latest.current) setResult({ userId, request, value });
    };
    void (async () => {
      try {
        const users = await client
          .from("users")
          .select("id, role, status, nickname")
          .eq("id", userId)
          .maybeSingle();
        if (users.error) return finish({ status: "error" });
        const me = (users.data as Me | null) ?? null;
        let enrollmentCount = 0;
        if (me && me.role === "student" && me.status === "active") {
          const enrollments = await client
            .from("enrollments")
            .select("id", { count: "exact", head: true })
            .eq("student_id", userId);
          if (enrollments.error) return finish({ status: "error" });
          enrollmentCount = enrollments.count ?? 0;
        }
        finish({
          status: "ready",
          me,
          enrollmentCount,
          landing: landingScreen({ hasSession: true, user: me, enrollmentCount }),
        });
      } catch {
        finish({ status: "error" });
      }
    })();
    return () => {
      active = false;
      // 로그아웃·다시 시도·다른 사용자: 이전 결과를 버린다(같은 사용자로 다시 로그인해도 새로 읽는다)
      setResult(null);
    };
  }, [client, userId, request]);

  const reload = useCallback(() => setRequest((n) => n + 1), []);

  const account = useMemo<AccountState>(() => {
    if (!userId) return { status: "idle" };
    if (!result || result.userId !== userId || result.request !== request) {
      return { status: "loading" };
    }
    return result.value;
  }, [userId, result, request]);

  const value = useMemo(() => ({ account, reload }), [account, reload]);
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountContextValue {
  const value = useContext(AccountContext);
  if (!value) throw new Error("AccountProvider 안에서 써야 합니다");
  return value;
}

/** 학생 화면에서 쓰는 내 정보. 학생 화면은 landing이 S-04·S-05일 때만 열린다 */
export function useStudent(): { me: Me; enrollmentCount: number; reload: () => void } | null {
  const { account, reload } = useAccount();
  if (account.status !== "ready" || !account.me) return null;
  if (account.landing !== "S-04" && account.landing !== "S-05") return null;
  return { me: account.me, enrollmentCount: account.enrollmentCount, reload };
}
