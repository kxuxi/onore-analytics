import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  errorLog: {
    count: vi.fn(),
    create: vi.fn(),
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  $queryRaw: vi.fn(),
}));
const auth = vi.hoisted(() => ({ denied: null as Response | null }));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/authGuard", () => ({ requireAdmin: () => auth.denied }));

import { GET as health } from "@/app/api/health/route";
import { GET, POST } from "@/app/api/error-reports/route";
import { makeErrorResponse } from "@/lib/apiError";

const report = (body: unknown) =>
  new Request("http://localhost/api/error-reports", {
    method: "POST",
    headers: { "Content-Type": "application/json", "user-agent": "UA" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  auth.denied = null;
  prismaMock.errorLog.count.mockResolvedValue(0);
  prismaMock.errorLog.create.mockResolvedValue({});
  prismaMock.errorLog.findMany.mockResolvedValue([]);
  prismaMock.errorLog.deleteMany.mockResolvedValue({ count: 0 });
  prismaMock.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
});

describe("GET /api/health", () => {
  it("DBに接続できれば200", async () => {
    const res = await health();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", db: "ok" });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("DBに接続できなければ503（内部情報は返さない）", async () => {
    prismaMock.$queryRaw.mockRejectedValue(new Error("connect ECONNREFUSED db:5432"));
    const res = await health();
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("ECONNREFUSED");
  });
});

describe("POST /api/error-reports", () => {
  it("ブラウザのエラーを長さを切り詰めて記録する", async () => {
    const res = await POST(
      report({ message: "x".repeat(5000), stack: "at a", url: "http://a/", scope: "s" })
    );
    expect(res.status).toBe(200);
    const { data } = prismaMock.errorLog.create.mock.calls[0][0];
    expect(data).toMatchObject({
      source: "client",
      scope: "s",
      stack: "at a",
      userAgent: "UA",
    });
    expect(data.message).toHaveLength(1000);
  });

  it("message が無ければ400で記録しない", async () => {
    expect((await POST(report({ stack: "at a" }))).status).toBe(400);
    expect(prismaMock.errorLog.create).not.toHaveBeenCalled();
  });

  it("短時間に大量に届いたら429で記録しない", async () => {
    prismaMock.errorLog.count.mockResolvedValue(30);
    expect((await POST(report({ message: "boom" }))).status).toBe(429);
    expect(prismaMock.errorLog.create).not.toHaveBeenCalled();
  });
});

describe("GET /api/error-reports", () => {
  it("未ログインには返さない", async () => {
    auth.denied = new Response(null, { status: 401 });
    expect((await GET()).status).toBe(401);
    expect(prismaMock.errorLog.findMany).not.toHaveBeenCalled();
  });

  it("新しい順の一覧と直近24時間の件数を返す", async () => {
    prismaMock.errorLog.count.mockResolvedValue(4);
    prismaMock.errorLog.findMany.mockResolvedValue([
      {
        id: 2,
        source: "server",
        scope: "api/state POST",
        message: "boom",
        stack: "",
        url: "",
        userAgent: "",
        createdAt: new Date("2026-11-29T05:00:00Z"),
      },
    ]);
    const body = await (await GET()).json();
    expect(body.last24h).toBe(4);
    expect(body.errors[0]).toMatchObject({
      id: 2,
      message: "boom",
      createdAt: "2026-11-29T05:00:00.000Z",
    });
  });
});

describe("makeErrorResponse", () => {
  it("API の例外をサーバーのエラーとして記録し、500を返す", async () => {
    const res = await makeErrorResponse("api/state")("POST", new Error("boom"));
    expect(res.status).toBe(500);
    expect(prismaMock.errorLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source: "server",
        scope: "api/state POST",
        message: "boom",
      }),
    });
  });

  it("記録に失敗しても500の応答は返す", async () => {
    prismaMock.errorLog.create.mockRejectedValue(new Error("db down"));
    const res = await makeErrorResponse("api/state")("GET", new Error("boom"));
    expect(res.status).toBe(500);
  });
});
