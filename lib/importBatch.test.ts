import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  importBatch: {
    create: vi.fn(),
    findMany: vi.fn(),
    findFirst: vi.fn(),
    deleteMany: vi.fn(),
    update: vi.fn(),
  },
  battleRecord: { deleteMany: vi.fn() },
  warlord: { updateMany: vi.fn(), deleteMany: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import {
  IMPORT_BATCH_KEEP,
  latestImportBatch,
  saveImportBatch,
  undoImportBatch,
} from "./importBatch";

const before = {
  name: "信長",
  faction: "織田",
  type: "武特",
  branch: "騎兵",
  actions: ["07/25 20:00"],
  lastActionAt: "07/25 20:00",
  updatedAt: 100,
  term: 150,
};

const batch = {
  id: 7,
  savedAt: BigInt(1234),
  term: 150,
  username: "admin",
  recordCount: 3,
  warlordsBefore: [
    { name: "信長", term: 150, before },
    { name: "新顔", term: 150, before: null },
  ],
  createdAt: new Date("2026-11-29T05:00:00Z"),
  undoneAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.importBatch.findMany.mockResolvedValue([]);
  prismaMock.importBatch.findFirst.mockResolvedValue(batch);
  prismaMock.battleRecord.deleteMany.mockReturnValue("delete-records");
  prismaMock.warlord.updateMany.mockReturnValue("restore");
  prismaMock.warlord.deleteMany.mockReturnValue("remove");
  prismaMock.importBatch.update.mockReturnValue("mark");
  prismaMock.$transaction.mockResolvedValue([{ count: 3 }]);
});

describe("saveImportBatch", () => {
  it(`控えを保存し、${IMPORT_BATCH_KEEP}回より古い控えを捨てる`, async () => {
    prismaMock.importBatch.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
    await saveImportBatch({
      savedAt: 1234,
      term: 150,
      username: "admin",
      recordCount: 3,
      snapshots: [{ name: "信長", term: 150, before }],
    });
    expect(prismaMock.importBatch.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ savedAt: BigInt(1234), recordCount: 3 }),
    });
    expect(prismaMock.importBatch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: IMPORT_BATCH_KEEP })
    );
    expect(prismaMock.importBatch.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [1, 2] } },
    });
  });
});

describe("latestImportBatch", () => {
  it("まだ取り消していない最新の取り込みを返す", async () => {
    expect(await latestImportBatch()).toEqual({
      id: 7,
      term: 150,
      username: "admin",
      recordCount: 3,
      warlordCount: 2,
      createdAt: "2026-11-29T05:00:00.000Z",
    });
    expect(prismaMock.importBatch.findFirst).toHaveBeenCalledWith({
      where: { undoneAt: null },
      orderBy: { id: "desc" },
    });
  });
});

describe("undoImportBatch", () => {
  it("その回の履歴を消し、既存の武将は戻し、新規の武将は能力値が無ければ消す", async () => {
    const result = await undoImportBatch(7);

    expect(result).toEqual({ ok: true, deletedRecords: 3, restoredWarlords: 2 });
    expect(prismaMock.battleRecord.deleteMany).toHaveBeenCalledWith({
      where: { savedAt: BigInt(1234) },
    });
    // 既存の武将: 戦闘の取り込みで変わる項目だけを戻す（能力値には触れない）。
    const restore = prismaMock.warlord.updateMany.mock.calls[0][0];
    expect(restore.where).toEqual({ name: "信長", term: 150 });
    expect(restore.data).toMatchObject({
      faction: "織田",
      actions: ["07/25 20:00"],
      lastActionAt: "07/25 20:00",
      updatedAt: BigInt(100),
    });
    expect(restore.data).not.toHaveProperty("power");
    // 新規の武将: 後から能力値が入っていない場合だけ消す。
    expect(prismaMock.warlord.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        name: "新顔",
        term: 150,
        power: null,
        strategy: null,
      }),
    });
    expect(prismaMock.importBatch.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { undoneAt: expect.any(Date) },
    });
    expect(prismaMock.$transaction).toHaveBeenCalledWith([
      "delete-records",
      "restore",
      "remove",
      "mark",
    ]);
  });

  it("最新でない取り込みは取り消さない", async () => {
    expect(await undoImportBatch(6)).toEqual({ ok: false, reason: "not-latest" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("取り消せる取り込みが無ければ何もしない", async () => {
    prismaMock.importBatch.findFirst.mockResolvedValue(null);
    expect(await undoImportBatch(7)).toEqual({ ok: false, reason: "not-latest" });
  });
});
