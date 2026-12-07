/**
 * ブラウザで起きたエラーをサーバーへ送る（/api/error-reports）。
 * 同じ内容は1回だけ、1回の表示につき最大 {@link MAX_REPORTS} 件まで送る。
 * 送信の失敗は無視する（報告のために画面を壊さない）。
 */
const MAX_REPORTS = 5;
const sent = new Set<string>();

export function reportClientError(error: unknown, scope: string): void {
  if (typeof window === "undefined") return;
  const message =
    error instanceof Error ? error.message || error.name : String(error);
  if (!message || sent.has(message) || sent.size >= MAX_REPORTS) return;
  sent.add(message);
  try {
    void fetch("/api/error-reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        scope,
        message,
        stack: error instanceof Error ? error.stack : undefined,
        url: window.location.href,
      }),
    }).catch(() => {});
  } catch {
    // 送れない環境では何もしない。
  }
}
