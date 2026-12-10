import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  warlord: {
    findMany: vi.fn(),
    upsert: vi.fn(),
  },
  battleRecord: {
    findMany: vi.fn(),
    createMany: vi.fn(),
  },
  unitType: {
    createMany: vi.fn(),
  },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
}));
const saveImportBatch = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/authGuard", () => ({
  requireAdmin: () => null,
  getSessionUser: () => ({ uid: 1, username: "admin", exp: 0 }),
}));
vi.mock("@/lib/importBatch", () => ({ saveImportBatch }));

import { GET, POST } from "@/app/api/state/route";
import { GET as GET_VERSION } from "@/app/api/state/version/route";
import { warlordKey } from "@/lib/storage";

function postRequest(term?: number): Request {
  const query = term == null ? "" : `?term=${term}`;
  return new Request(`http://localhost/api/state${query}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ warlords: [], records: [] }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.warlord.findMany.mockResolvedValue([]);
  prismaMock.battleRecord.findMany.mockResolvedValue([]);
  prismaMock.battleRecord.createMany.mockResolvedValue({ count: 0 });
  prismaMock.unitType.createMany.mockResolvedValue({ count: 0 });
  // 版の計算は戦闘履歴と武将の2つの集計クエリ。SQL の対象テーブルで返す行を分ける。
  prismaMock.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) =>
    strings.join("").includes('"BattleRecord"')
      ? [
          { term: 152, n: 3, max_id: 9 },
          { term: 151, n: 5, max_id: 7 },
        ]
      : [{ term: 152, n: 2, h: "0123456789abcdef0123456789abcdef" }]
  );
  prismaMock.$transaction.mockImplementation(async (queries: unknown[]) =>
    Promise.all(queries)
  );
});

const CURRENT_VERSION = "3-9-2-0123456789abcdef";

describe("GET /api/state/version", () => {
  it("期を指定すると、その期の戦闘履歴の件数・最大idと武将の内容から版を返す", async () => {
    const response = await GET_VERSION(
      new Request("http://localhost/api/state/version?term=152")
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ version: CURRENT_VERSION });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("期を省略すると全期の版をまとめて返し、武将のいない期も版を持つ", async () => {
    const response = await GET_VERSION(
      new Request("http://localhost/api/state/version")
    );

    await expect(response.json()).resolves.toEqual({
      versions: { "152": CURRENT_VERSION, "151": "5-7-0-" },
    });
  });
});

describe("GET /api/state", () => {
  it("URLの版が現在の版と一致するときは長期キャッシュを許可する", async () => {
    const response = await GET(
      new Request(`http://localhost/api/state?term=152&v=${CURRENT_VERSION}`)
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=31536000, s-maxage=31536000, immutable"
    );
  });

  it("URLの版が古いときはキャッシュさせない", async () => {
    const response = await GET(
      new Request("http://localhost/api/state?term=152&v=1-1-1-old")
    );

    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("版なしのときは版を調べず、キャッシュさせない", async () => {
    const response = await GET(new Request("http://localhost/api/state?term=152"));

    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it("武将と戦闘履歴はその期の分だけを読む", async () => {
    await GET(new Request("http://localhost/api/state?term=152"));

    expect(prismaMock.warlord.findMany).toHaveBeenCalledWith({ where: { term: 152 } });
    expect(prismaMock.battleRecord.findMany).toHaveBeenCalledWith({
      where: { term: 152 },
      orderBy: { id: "asc" },
    });
  });

  it.each(["", "?term=all", "?term=0"])(
    "期の指定がない・不正（%s）なら全期間は返さず400にする",
    async (query) => {
      const response = await GET(new Request(`http://localhost/api/state${query}`));

      expect(response.status).toBe(400);
      expect(prismaMock.battleRecord.findMany).not.toHaveBeenCalled();
      expect(prismaMock.warlord.findMany).not.toHaveBeenCalled();
    }
  );
});

describe("POST /api/state", () => {
  it("term指定時は登録後の履歴をその期だけ取得する", async () => {
    const response = await POST(postRequest(147));

    expect(response.status).toBe(200);
    expect(prismaMock.battleRecord.findMany).toHaveBeenCalledWith({
      where: { term: 147 },
      orderBy: { id: "asc" },
    });
  });

  it("term未指定時は登録せずに400を返す", async () => {
    const response = await POST(postRequest());

    expect(response.status).toBe(400);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.battleRecord.findMany).not.toHaveBeenCalled();
  });

  it("登録前は入力に含まれる武将だけを読み、登録後は登録期の武将を返す", async () => {
    const warlord = {
      name: "織田信長",
      type: "武特",
      branch: "騎兵",
      term: 147,
      updatedAt: 1,
    };
    const existingRow = {
      ...warlord,
      household: null,
      faction: "織田家",
      unit: null,
      battleAt: null,
      lastActionAt: null,
      actions: [],
      updatedAt: 1n,
      power: 99,
      intelligence: null,
      leadership: null,
      politics: null,
      strategy: null,
      selfPr: null,
      statsRaw: null,
    };
    const unrelatedRow = {
      ...existingRow,
      name: "武田信玄",
      faction: "武田家",
    };
    prismaMock.warlord.findMany
      .mockResolvedValueOnce([existingRow])
      .mockResolvedValueOnce([existingRow, unrelatedRow]);
    prismaMock.warlord.upsert.mockResolvedValue(warlord);

    const request = new Request("http://localhost/api/state?term=147", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ warlords: [warlord], records: [] }),
    });
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(prismaMock.warlord.findMany).toHaveBeenNthCalledWith(1, {
      where: { name: { in: ["織田信長"] } },
    });
    expect(prismaMock.warlord.findMany).toHaveBeenNthCalledWith(2, {
      where: { term: 147 },
    });
    expect(prismaMock.warlord.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { name_term: { name: "織田信長", term: 147 } },
        update: expect.objectContaining({ power: 99 }),
      })
    );
    await expect(response.json()).resolves.toMatchObject({
      db: {
        [warlordKey("織田信長", 147)]: { power: 99 },
        [warlordKey("武田信玄", 147)]: { faction: "武田家" },
      },
      log: [],
    });
  });

  it("取り込み前の武将を控え、控えに失敗しても登録は成功させる", async () => {
    const line =
      "【1戦目】 1583年4月 07/25 20:00 京都 織田 信長 織田家 武特 騎馬隊 騎兵 槍 鎧 " +
      "V.S. 武田 勝頼 武田家 統特 騎馬隊 騎兵 馬 旗 信長の勝利 12";
    const warlord = (name: string) => ({
      name,
      type: "武特",
      branch: "騎兵",
      term: 150,
      updatedAt: 1,
    });
    const request = () =>
      new Request("http://localhost/api/state?term=150", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warlords: [warlord("信長"), warlord("勝頼")],
          records: [{ line, term: 150, savedAt: 1 }],
        }),
      });
    // 信長だけが取り込み前から居る。
    prismaMock.warlord.findMany.mockResolvedValue([
      {
        name: "信長",
        household: null,
        faction: "織田",
        type: "武特",
        branch: "騎兵",
        unit: null,
        battleAt: null,
        lastActionAt: null,
        actions: [],
        term: 150,
        updatedAt: BigInt(0),
        power: null,
        intelligence: null,
        leadership: null,
        politics: null,
        strategy: null,
        selfPr: null,
        maxTroops: null,
        statsRaw: null,
        iconUrl: null,
      },
    ]);
    prismaMock.battleRecord.createMany.mockResolvedValue({ count: 1 });

    expect((await POST(request())).status).toBe(200);
    const saved = saveImportBatch.mock.calls[0][0];
    expect(saved).toMatchObject({ term: 150, username: "admin", recordCount: 1 });
    // 履歴に付けた目印と同じ値で控える（取り消しはこの値で履歴を特定する）。
    const { data } = prismaMock.battleRecord.createMany.mock.calls[0][0];
    expect(BigInt(saved.savedAt)).toBe(data[0].savedAt);
    expect(saved.snapshots).toEqual([
      { name: "信長", term: 150, before: expect.objectContaining({ faction: "織田" }) },
      { name: "勝頼", term: 150, before: null },
    ]);

    saveImportBatch.mockRejectedValueOnce(new Error("table missing"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(request())).status).toBe(200);
  });
});
