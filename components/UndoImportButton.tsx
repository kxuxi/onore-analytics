"use client";

import { useEffect, useState } from "react";
import {
  fetchLatestImport,
  undoImport,
  type ImportBatchSummary,
} from "@/lib/api";

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * 「直前の取り込みを取り消す」ボタン（管理者のみ）。
 * 取り消せる取り込みがあるときだけ表示する。reloadKey が変わるたびに取り直す。
 */
export function UndoImportButton({
  reloadKey,
  onUndone,
}: {
  /** 登録のたびに変わる値。変わると直前の取り込みを取り直す。 */
  reloadKey: unknown;
  /** 取り消し後に画面のデータを取り直す。 */
  onUndone: () => void | Promise<void>;
}) {
  const [batch, setBatch] = useState<ImportBatchSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    fetchLatestImport()
      .then((b) => active && setBatch(b))
      .catch(() => active && setBatch(null));
    return () => {
      active = false;
    };
  }, [reloadKey, version]);

  if (!batch && !message) return null;

  const handleUndo = async () => {
    if (!batch || busy) return;
    const ok = window.confirm(
      `${formatWhen(batch.createdAt)} の取り込み（${batch.term}期・戦闘履歴 ${batch.recordCount}件・武将 ${batch.warlordCount}人）を取り消します。\n` +
        "この回に追加した戦闘履歴を削除し、武将を取り込み前の状態へ戻します。よろしいですか？"
    );
    if (!ok) return;
    setBusy(true);
    setMessage(null);
    try {
      const r = await undoImport(batch.id);
      setMessage(
        `取り消しました（戦闘履歴 −${r.deletedRecords}件・武将 ${r.restoredWarlords}人を元に戻しました）`
      );
      await onUndone();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "取り消しに失敗しました");
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
    }
  };

  return (
    <div className="undo-import" aria-live="polite">
      {batch && (
        <button
          type="button"
          className="btn"
          onClick={handleUndo}
          disabled={busy}
        >
          {busy
            ? "取り消し中…"
            : `直前の取り込みを取り消す（${formatWhen(batch.createdAt)}・${batch.recordCount}件）`}
        </button>
      )}
      {message && <span className="muted undo-import-message">{message}</span>}
    </div>
  );
}
