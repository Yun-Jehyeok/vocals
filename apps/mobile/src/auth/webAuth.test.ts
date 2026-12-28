// 웹 카카오 로그인 돌아오기(webAuth.ts) 단위 테스트 — 이슈 #192, docs/tech-stack.md 3.13 (AUTH-01)
// 화면 흐름 전체는 tests/acceptance/192-web-app.test.tsx(QA)가 본다.
import type { SupabaseClient } from "@supabase/supabase-js";
import { currentWebUrl, exchangeWebCallback, webAuthRedirectUri } from "./webAuth";

const g = globalThis as unknown as Record<string, unknown>;

function fakeClient(result: { error: unknown } = { error: null }) {
  const exchangeCodeForSession = jest.fn(async (_code: string) => result);
  const client = { auth: { exchangeCodeForSession } } as unknown as SupabaseClient;
  return { client, exchangeCodeForSession };
}

afterEach(() => {
  delete g.location;
});

describe("웹 로그인 돌아올 주소 (AUTH-01)", () => {
  it("AUTH-01 브라우저면 <origin>/auth/callback, 지금 주소를 읽는다", () => {
    g.location = {
      href: "https://vocals-web.example/auth/callback?code=c1",
      origin: "https://vocals-web.example",
    };
    expect(webAuthRedirectUri()).toBe("https://vocals-web.example/auth/callback");
    expect(currentWebUrl()).toBe("https://vocals-web.example/auth/callback?code=c1");
  });

  it("AUTH-01 브라우저가 아니면(location 없음) null", () => {
    expect(webAuthRedirectUri()).toBeNull();
    expect(currentWebUrl()).toBeNull();
  });
});

describe("웹 콜백 코드 교환 (AUTH-01)", () => {
  it("AUTH-01 같은 코드는 한 번만 교환하고 처음 결과를 돌려준다", async () => {
    const { client, exchangeCodeForSession } = fakeClient();
    const url = "https://w.example/auth/callback?code=once-1";
    await expect(exchangeWebCallback(client, url)).resolves.toBe(true);
    await expect(exchangeWebCallback(client, url)).resolves.toBe(true);
    expect(exchangeCodeForSession).toHaveBeenCalledTimes(1);
    expect(exchangeCodeForSession).toHaveBeenCalledWith("once-1");
  });

  it("AUTH-01 오류로 돌아왔거나 코드가 없으면 교환하지 않고 false", async () => {
    const { client, exchangeCodeForSession } = fakeClient();
    await expect(
      exchangeWebCallback(
        client,
        "https://w.example/auth/callback?error=access_denied&error_description=User+denied",
      ),
    ).resolves.toBe(false);
    await expect(exchangeWebCallback(client, "https://w.example/auth/callback")).resolves.toBe(
      false,
    );
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("AUTH-01 교환이 오류를 돌려주거나 예외면 false", async () => {
    const failed = fakeClient({ error: { message: "flow_state_not_found" } });
    await expect(
      exchangeWebCallback(failed.client, "https://w.example/auth/callback?code=fail-1"),
    ).resolves.toBe(false);
    const thrown = {
      auth: {
        exchangeCodeForSession: async () => {
          throw new Error("network");
        },
      },
    } as unknown as SupabaseClient;
    await expect(
      exchangeWebCallback(thrown, "https://w.example/auth/callback?code=throw-1"),
    ).resolves.toBe(false);
  });
});
