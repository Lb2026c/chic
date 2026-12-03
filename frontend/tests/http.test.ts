import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { createPinia, setActivePinia } from "pinia";

// Keep the native bridge present because session.ts registers its event listener at import time.
const emitted: Array<{ event: string; payload: unknown[] }> = [];
const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
const originalUni = Object.getOwnPropertyDescriptor(globalThis, "uni");

globalThis.uni = {
  $emit(event: string, ...payload: unknown[]) {
    emitted.push({ event, payload });
    for (const listener of listeners.get(event) ?? []) listener(...payload);
  },
  $on(event: string, listener: (...args: unknown[]) => void) {
    listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  },
  getStorageSync(key: string) {
    throw new Error(`H5 test unexpectedly accessed uni storage: ${key}`);
  },
  setStorageSync() {
    throw new Error("H5 test unexpectedly wrote uni storage");
  },
  removeStorageSync() {
    throw new Error("H5 test unexpectedly removed uni storage");
  },
  request() {
    throw new Error("H5 test unexpectedly called uni.request");
  },
} as typeof globalThis.uni;

const http = await import("../src/services/http");
const auth = await import("../src/services/auth");
const assets = await import("../src/services/assets");
const session = await import("../src/stores/session");

type FetchCall = { input: RequestInfo | URL; init?: RequestInit };
let fetchCalls: FetchCall[] = [];
const originalFetch = globalThis.fetch;

function jsonResponse(value: unknown, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(value),
  } as Response;
}

function setFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> | Response) {
  globalThis.fetch = (async (input, init) => {
    fetchCalls.push({ input, init });
    return handler(input, init);
  }) as typeof fetch;
}

before(() => {
  assert.equal(http.isWebPlatform(), true, "tests must execute the H5 branch");
});

beforeEach(() => {
  fetchCalls = [];
  emitted.length = 0;
  listeners.clear();
  setActivePinia(createPinia());
  setFetch(() => {
    throw new Error("Unexpected fetch; tests must explicitly supply every response");
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

after(() => {
  if (originalUni) Object.defineProperty(globalThis, "uni", originalUni);
  else Reflect.deleteProperty(globalThis, "uni");
});

describe("H5 request transport", () => {
  it("uses fetch credentials and JSON encoding for object data", async () => {
    setFetch((_input, init) => {
      assert.equal(init?.method, "POST");
      assert.equal(init?.credentials, "include");
      assert.equal(init?.headers && (init.headers as Record<string, string>)["Content-Type"], "application/json");
      assert.equal(init?.body, JSON.stringify({ email: "a@example.com" }));
      return jsonResponse({ ok: true });
    });

    const result = await http.requestRaw<{ ok: boolean }>("/api/test", {
      method: "POST",
      data: { email: "a@example.com" },
    });

    assert.deepEqual(result, { ok: true });
    assert.equal(fetchCalls.length, 1);
  });

  it("keeps guest login on the business endpoint and unwraps the user", async () => {
    setFetch((input, init) => {
      assert.equal(String(input), "/api/v1/auth/guest");
      assert.equal(init?.method, "POST");
      assert.equal(init?.credentials, "include");
      return jsonResponse({ user: { id: "guest-1", name: "Guest" } });
    });

    assert.deepEqual(await auth.guestLogin(), { id: "guest-1", name: "Guest" });
  });

  it("sends sign-in through the native auth endpoint with an encoded body", async () => {
    setFetch((input, init) => {
      assert.equal(String(input), "/api/auth/sign-in/email");
      assert.equal(init?.method, "POST");
      assert.equal((init?.headers as Record<string, string>)["Content-Type"], "application/json");
      assert.equal(init?.body, JSON.stringify({ email: "a@example.com", password: "secret" }));
      return jsonResponse({ user: { id: "u-1", name: "Ada" } });
    });

    assert.deepEqual(await auth.signIn("a@example.com", "secret"), { id: "u-1", name: "Ada" });
  });

  it("emits the unauthorized event and preserves API error details", async () => {
    setFetch(() => jsonResponse({ message: "登录已过期", code: 40101, traceId: "trace-1" }, 401));

    await assert.rejects(http.requestRaw("/api/private"), (error: unknown) => {
      assert.ok(error instanceof http.ApiError);
      assert.equal(error.status, 401);
      assert.equal(error.code, 40101);
      assert.equal(error.traceId, "trace-1");
      assert.equal(error.message, "登录已过期");
      return true;
    });
    assert.deepEqual(emitted, [{ event: "chic:unauthorized", payload: [] }]);
  });

  it("unwraps the business envelope for the current user without sending a body", async () => {
    setFetch((input, init) => {
      assert.equal(String(input), "/api/v1/auth/me");
      assert.equal(init?.method, "GET");
      assert.equal(init?.credentials, "include");
      assert.equal(init?.body, undefined);
      assert.deepEqual(init?.headers, {});
      return jsonResponse({ code: 0, data: { id: "u-current", name: "Ada" } });
    });

    assert.deepEqual(await auth.currentUser(), { id: "u-current", name: "Ada" });
  });

  it("rejects a response missing the business envelope", async () => {
    setFetch(() => jsonResponse({ user: { id: "u-1" } }));
    await assert.rejects(http.apiRequest("/auth/me"), (error: unknown) => {
      assert.ok(error instanceof http.ApiError);
      assert.equal(error.status, 200);
      assert.equal(error.message, "服务返回格式错误");
      return true;
    });
  });

  it("turns a non-zero business envelope into an ApiError", async () => {
    setFetch(() => jsonResponse({ code: 409, message: "名称已存在", traceId: "trace-2", data: null }));

    await assert.rejects(http.apiRequest("/items"), (error: unknown) => {
      assert.ok(error instanceof http.ApiError);
      assert.equal(error.status, 200);
      assert.equal(error.code, 409);
      assert.equal(error.traceId, "trace-2");
      assert.equal(error.message, "名称已存在");
      return true;
    });
  });

  it("rejects an unparseable response with a transport ApiError", async () => {
    setFetch(() => ({ status: 502, ok: false, text: async () => "upstream unavailable" }) as Response);

    await assert.rejects(http.requestRaw("/api/downstream"), (error: unknown) => {
      assert.ok(error instanceof http.ApiError);
      assert.equal(error.status, 502);
      assert.equal(error.message, "服务器返回了无法识别的响应");
      return true;
    });
  });

  it("reports fetch failures as connection errors", async () => {
    setFetch(() => Promise.reject(new Error("socket closed")));

    await assert.rejects(http.requestRaw("/api/downstream"), (error: unknown) => {
      assert.ok(error instanceof http.ApiError);
      assert.equal(error.status, 0);
      assert.equal(error.message, "无法连接服务，请检查后端是否启动");
      return true;
    });
  });

  it("clears the request timeout after a successful response", async (t) => {
    const createTimer = t.mock.method(globalThis, "setTimeout");
    const cancelTimer = t.mock.method(globalThis, "clearTimeout");
    setFetch(() => jsonResponse({ ok: true }));

    await http.requestRaw("/api/fast", { timeout: 30_000 });

    assert.equal(createTimer.mock.calls.length, 1);
    assert.equal(createTimer.mock.calls[0].arguments[1], 30_000);
    assert.equal(cancelTimer.mock.calls.length, 1);
    assert.equal(cancelTimer.mock.calls[0].arguments[0], createTimer.mock.calls[0].result);
  });

  it("aborts a request at the configured timeout", async () => {
    setFetch((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    }));

    await assert.rejects(http.requestRaw("/api/slow", { timeout: 10 }), (error: unknown) => {
      assert.ok(error instanceof http.ApiError);
      assert.equal(error.status, 0);
      assert.equal(error.message, "请求超时，请重试");
      return true;
    });
  });

  it("passes ArrayBuffer through as raw binary without JSON headers", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    setFetch((_input, init) => {
      assert.equal(init?.credentials, "include");
      assert.equal(init?.body, bytes);
      assert.equal((init?.headers as Record<string, string>)["Content-Type"], undefined);
      return jsonResponse({ accepted: true });
    });

    assert.deepEqual(await http.requestRaw("/api/binary", { method: "PUT", data: bytes }), { accepted: true });
  });
});

describe("H5 asset upload", () => {
  it("fetches a source Blob and uploads it as raw binary with its MIME type", async () => {
    const source = new Blob([new Uint8Array([7, 8, 9])], { type: "image/png" });
    setFetch((input, init) => {
      if (String(input) === "blob:chosen-image") {
        assert.equal(init, undefined);
        return { ok: true, status: 200, blob: async () => source } as Response;
      }
      assert.equal(String(input), "/api/v1/assets");
      assert.equal(init?.method, "POST");
      assert.equal((init?.headers as Record<string, string>)["Content-Type"], "image/png");
      assert.equal(init?.body, source);
      assert.equal((init?.headers as Record<string, string>)["Content-Type"].includes("multipart"), false);
      return jsonResponse({ code: 0, data: { id: "asset-1", url: "/api/v1/assets/asset-1" } });
    });

    assert.deepEqual(await assets.uploadImage("blob:chosen-image"), { id: "asset-1", url: "/api/v1/assets/asset-1" });
    assert.equal(fetchCalls.length, 2);
  });
});

describe("session unauthorized handling", () => {
  it("does not let an older restore overwrite a newer explicit login", async () => {
    const store = session.useSessionStore();
    let release!: (response: Response) => void;
    const delayed = new Promise<Response>((resolve) => { release = resolve; });
    setFetch((input) => String(input) === "/api/v1/auth/me"
      ? delayed
      : jsonResponse({ user: { id: "u-new", name: "New" } }));
    const restoring = store.restore();
    await store.login("new@example.com", "secret");
    release(jsonResponse({ code: 0, data: { id: "u-old", name: "Old" } }));
    await restoring;
    assert.equal(store.user?.id, "u-new");
  });

  it("finishes restoring even when the session check returns unauthorized", async () => {
    const store = session.useSessionStore();
    setFetch(() => jsonResponse({ message: "登录已过期" }, 401));

    await store.restore();

    assert.equal(store.user, null);
    assert.equal(store.loading, false);
    assert.equal(store.ready, true);
  });

  it("clears the session user when a request emits unauthorized", async () => {
    const store = session.useSessionStore();
    setFetch((input) => {
      if (String(input) === "/api/auth/sign-in/email") return jsonResponse({ user: { id: "u-2", name: "Sam" } });
      return jsonResponse({ message: "登录已过期" }, 401);
    });

    await store.login("sam@example.com", "secret");
    assert.equal(store.user?.id, "u-2");
    await assert.rejects(http.requestRaw("/api/private"));
    assert.equal(store.user, null);
  });
});
