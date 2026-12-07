"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/reportClientError";

/** 画面で拾われなかった例外・Promise の失敗をサーバーへ報告する（表示は無い）。 */
export function ErrorReporter() {
  useEffect(() => {
    const onError = (e: ErrorEvent) =>
      reportClientError(e.error ?? e.message, "window.onerror");
    const onRejection = (e: PromiseRejectionEvent) =>
      reportClientError(e.reason, "unhandledrejection");
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
