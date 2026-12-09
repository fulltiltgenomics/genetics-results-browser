import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installLoginRequiredReload, reloadOnLoginRequired } from "./loginRequired";

const loginRequired = () => new Response(null, { status: 401, headers: { "X-Login-Required": "1" } });

describe("login-required reload", () => {
  const reload = vi.fn();
  let upstream: ReturnType<typeof vi.fn>;
  const realFetch = window.fetch;
  const realLocation = window.location;

  beforeEach(() => {
    reload.mockClear();
    window.sessionStorage.clear();
    Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, reload } });
    upstream = vi.fn();
    window.fetch = upstream as unknown as typeof window.fetch;
    installLoginRequiredReload();
  });

  afterEach(() => {
    window.fetch = realFetch;
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
    vi.useRealTimers();
  });

  it("reloads once when a read is told to log in, and hands the response back", async () => {
    upstream.mockImplementation(async () => loginRequired());
    const response = await window.fetch("/api/v1/datasets");
    await window.fetch("/chat/v1/chat/sessions");
    expect(response.status).toBe(401);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("leaves a backend's own 401 alone", async () => {
    upstream.mockResolvedValue(new Response(null, { status: 401 }));
    await window.fetch("/api/v1/datasets");
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload under a write", async () => {
    upstream.mockImplementation(async () => loginRequired());
    await window.fetch("/chat/v1/chat", { method: "POST", body: "{}" });
    await window.fetch(new Request("http://localhost/chat/v1/chat", { method: "POST", body: "{}" }));
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads again only after the gap", async () => {
    vi.useFakeTimers();
    upstream.mockImplementation(async () => loginRequired());
    await window.fetch("/api/v1/datasets");
    vi.advanceTimersByTime(60_000);
    await window.fetch("/api/v1/datasets");
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5 * 60_000);
    await window.fetch("/api/v1/datasets");
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("covers an axios instance, which does not go through fetch", async () => {
    const answer = (status: number, headers: Record<string, string>) => async (config: any) =>
      Promise.reject(Object.assign(new Error("x"), { config, response: { status, headers, config } }));
    const instance = axios.create();
    reloadOnLoginRequired(instance);

    await expect(instance.get("/x", { adapter: answer(401, {}) })).rejects.toThrow();
    await expect(instance.post("/x", {}, { adapter: answer(401, { "x-login-required": "1" }) })).rejects.toThrow();
    expect(reload).not.toHaveBeenCalled();
    await expect(instance.get("/x", { adapter: answer(401, { "x-login-required": "1" }) })).rejects.toThrow();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
