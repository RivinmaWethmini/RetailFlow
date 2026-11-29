import { describe, expect, it, vi, beforeEach } from "vitest";
import { apiRequest, clearInMemoryTokens, getInMemoryAccessToken, safeRedirectPath, setInMemoryTokens } from "./api-client";

describe("api-client security helpers", () => {
  beforeEach(() => {
    clearInMemoryTokens();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("blocks open redirect attempts and permits only safe local paths", () => {
    expect(safeRedirectPath("/app/settings")).toBe("/app/settings");
    expect(safeRedirectPath("/app")).toBe("/app");
    expect(safeRedirectPath("https://evil.example/phish")).toBe("/app");
    expect(safeRedirectPath("//evil.example")).toBe("/app");
    expect(safeRedirectPath("/\\evil.example")).toBe("/app");
    expect(safeRedirectPath("/javascript:alert(1)")).toBe("/app");
    expect(safeRedirectPath(null)).toBe("/app");
  });

  it("stores access tokens strictly in memory and never writes them to localStorage", () => {
    setInMemoryTokens("jwt.token.value", "csrf-123");
    expect(getInMemoryAccessToken()).toBe("jwt.token.value");
    expect(localStorage.length).toBe(0);
    clearInMemoryTokens();
    expect(getInMemoryAccessToken()).toBeNull();
  });

  it("does not infinitely retry when refresh fails after a 401", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: false, error: { code: "UNAUTHORIZED", message: "Expired" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiRequest("/auth/me")).rejects.toThrow("Expired");
    // 1 original request + 1 refresh attempt = 2 calls total (no infinite loop)
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
