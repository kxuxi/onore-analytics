import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  warlord: { findMany: vi.fn(), upsert: vi.fn() },
  battleRecord: { aggregate: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/authGuard", () => ({ requireAdmin: () => null }));

import { POST } from "@/app/api/warlord-stats/route";

function postRequest(query: string): Request {
  return new Request(`http://localhost/api/warlord-stats${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stats: [] }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.warlord.findMany.mockResolvedValue([]);
});

describe("POST /api/warlord-stats", () => {
  it("応答の武将は指定した期の分だけを読む", async () => {
    const response = await POST(postRequest("?term=152"));

    expect(response.status).toBe(200);
    expect(prismaMock.warlord.findMany).toHaveBeenCalledWith({ where: { term: 152 } });
  });

  it("期の指定がなければ全期の武将は返さず400にする", async () => {
    const response = await POST(postRequest(""));

    expect(response.status).toBe(400);
    expect(prismaMock.warlord.findMany).not.toHaveBeenCalled();
  });
});
