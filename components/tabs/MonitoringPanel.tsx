"use client";

import { useCallback, useEffect, useState } from "react";
import {
  clearErrorLogs,
  fetchErrorLogs,
  fetchHealth,
  type ErrorLogEntry,
} from "@/lib/api";

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

/**
 * 「稼働状況とエラー」（管理者のみ）。
 * DB への接続可否と、サーバー・ブラウザで記録されたエラーを新しい順に示す。
 */
export function MonitoringPanel() {
  const [health, setHealth] = useState<{ ok: boolean; responseMs?: number } | null>(
    null
  );
  const [errors, setErrors] = useState<ErrorLogEntry[] | null>(null);
  const [last24h, setLast24h] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setLoadError(null);
    const [h, logs] = await Promise.all([
      fetchHealth(),
      fetchErrorLogs().catch((err: unknown) => {
        setLoadError(
          err instanceof Error ? err.message : "エラー記録の取得に失敗しました"
        );
        return null;
      }),
    ]);
    setHealth(h);
    if (logs) {
      setErrors(logs.errors);
      setLast24h(logs.last24h);
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleClear = async () => {
    if (!window.confirm("エラー記録をすべて消去します。よろしいですか？")) return;
    setBusy(true);
    try {
      await clearErrorLogs();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "消去に失敗しました");
    }
    await load();
  };

  return (
    <section className="panel">
      <div className="history-head">
        <h3 className="section-title">稼働状況とエラー</h3>
      </div>
      <p className="monitor-status">
        <span>
          データベース:{" "}
          {health == null ? (
            "確認中…"
          ) : health.ok ? (
            <strong className="monitor-ok">正常</strong>
          ) : (
            <strong className="monitor-ng">接続できません</strong>
          )}
          {health?.responseMs != null && (
            <span className="muted">（{health.responseMs}ms）</span>
          )}
        </span>
        <span>
          直近24時間のエラー: <strong>{last24h}</strong>件
        </span>
      </p>
      {loadError && <p className="monitor-ng">{loadError}</p>}
      <div className="row">
        <button type="button" className="btn" onClick={load} disabled={busy}>
          {busy ? "確認中…" : "再確認"}
        </button>
        {errors != null && errors.length > 0 && (
          <button
            type="button"
            className="btn faction-delete"
            onClick={handleClear}
            disabled={busy}
          >
            記録を消去
          </button>
        )}
      </div>
      {errors != null &&
        (errors.length === 0 ? (
          <p className="muted monitor-empty">記録されたエラーはありません。</p>
        ) : (
          <ul className="monitor-list">
            {errors.map((e) => (
              <li key={e.id}>
                <details>
                  <summary>
                    <span className="monitor-when">{formatWhen(e.createdAt)}</span>
                    <span className="tag">
                      {e.source === "client" ? "ブラウザ" : "サーバー"}
                    </span>
                    <span className="monitor-message">{e.message}</span>
                  </summary>
                  <dl className="monitor-detail">
                    {e.scope && (
                      <>
                        <dt>発生箇所</dt>
                        <dd>{e.scope}</dd>
                      </>
                    )}
                    {e.url && (
                      <>
                        <dt>URL</dt>
                        <dd>{e.url}</dd>
                      </>
                    )}
                    {e.userAgent && (
                      <>
                        <dt>ブラウザ</dt>
                        <dd>{e.userAgent}</dd>
                      </>
                    )}
                  </dl>
                  {e.stack && <pre className="monitor-stack">{e.stack}</pre>}
                </details>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
