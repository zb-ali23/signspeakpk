import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Storage must exist before authService is imported: module side effects touch sessionStorage.
function installStorage() {
  const make = () => {
    const map = new Map();
    return {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => { map.set(key, String(value)); },
      removeItem: (key) => { map.delete(key); },
      clear: () => { map.clear(); },
    };
  };
  globalThis.localStorage = make();
  globalThis.sessionStorage = make();
}

const USER = { id: "u1", name: "Test Account", email: "test@example.org", role: "user", profile: "deaf" };

let authService;
let fetchMock;

beforeEach(async () => {
  installStorage();
  fetchMock = vi.fn(async () => Response.json({ user: USER, csrfToken: "csrf-value" }));
  vi.stubGlobal("fetch", fetchMock);
  ({ authService } = await import("../src/services/authService.js"));
});

afterEach(() => vi.unstubAllGlobals());

describe("remember me", () => {
  it("sends remember to the server and stores the idle stand-down flag", async () => {
    await expect(authService.login("test@example.org", "secret1", true)).resolves.toEqual(USER);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toContain("/auth/login");
    expect(JSON.parse(options.body)).toMatchObject({ email: "test@example.org", password: "secret1", remember: true });
    expect(localStorage.getItem("ssp.remember")).toBe("1");
    expect(authService.remembered()).toBe(true);
  });

  it("clears a previous flag when logging in without remember", async () => {
    localStorage.setItem("ssp.remember", "1");
    await authService.login("test@example.org", "secret1");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).remember).toBe(false);
    expect(authService.remembered()).toBe(false);
  });

  it("uses the server session setting when refreshing the user", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ user: USER, csrfToken: "csrf-value", remembered: true }));
    await expect(authService.currentUser()).resolves.toEqual(USER);
    expect(authService.remembered()).toBe(true);

    fetchMock.mockResolvedValueOnce(Response.json({ user: USER, csrfToken: "csrf-value", remembered: false }));
    await expect(authService.currentUser()).resolves.toEqual(USER);
    expect(authService.remembered()).toBe(false);
  });

  it("clears a stale remember flag when the session has expired", async () => {
    localStorage.setItem("ssp.remember", "1");
    fetchMock.mockResolvedValueOnce(Response.json({ detail: "Authentication required." }, { status: 401 }));
    await expect(authService.currentUser()).resolves.toBeNull();
    expect(authService.remembered()).toBe(false);
  });

  it("clears the remember flag and stored mock user on logout", async () => {
    await authService.login("test@example.org", "secret1", true);
    localStorage.setItem("ssp.mockUser", "u1");
    localStorage.setItem("ssp.session", "legacy");
    sessionStorage.setItem("ssp.session", "legacy");
    let deliver;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { deliver = resolve; }));
    let isCurrent = true;
    const stale = authService.currentUser(() => isCurrent);
    const signal = fetchMock.mock.calls.at(-1)[1].signal;
    isCurrent = false;
    await authService.logout();
    expect(signal.aborted).toBe(true);
    deliver(Response.json({ user: USER, csrfToken: "stale-token", remembered: true }));
    await expect(stale).resolves.toBeNull();
    expect(authService.remembered()).toBe(false);
    expect(localStorage.getItem("ssp.remember")).toBe(null);
    expect(localStorage.getItem("ssp.mockUser")).toBe(null);
    expect(sessionStorage.getItem("ssp.mockUser")).toBe(null);
    expect(localStorage.getItem("ssp.session")).toBe(null);
    expect(sessionStorage.getItem("ssp.session")).toBe(null);
    await authService.sessionActivity();
    expect(fetchMock.mock.calls.at(-1)[1]).toMatchObject({ credentials: "include", redirect: "error", cache: "no-store" });
    expect(fetchMock.mock.calls.at(-1)[1].headers).not.toHaveProperty("X-CSRF-Token");
  });
});
