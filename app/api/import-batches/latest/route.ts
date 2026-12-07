import { NextResponse } from "next/server";
import { makeErrorResponse } from "@/lib/apiError";
import { requireAdmin } from "@/lib/authGuard";
import { latestImportBatch, undoImportBatch } from "@/lib/importBatch";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const errorResponse = makeErrorResponse("api/import-batches/latest");

/** 取り消せる直前の取り込みを返す（管理者のみ）。無ければ batch は null。 */
export async function GET() {
  try {
    const denied = requireAdmin();
    if (denied) return denied;
    return NextResponse.json({ batch: await latestImportBatch() });
  } catch (err) {
    return errorResponse("GET", err);
  }
}

/** 直前の取り込みを取り消す（管理者のみ）。?id= で画面に出ていた回を指定する。 */
export async function DELETE(req: Request) {
  try {
    const denied = requireAdmin();
    if (denied) return denied;
    const id = Number(new URL(req.url).searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json({ error: "id が不正です" }, { status: 400 });
    }
    const result = await undoImportBatch(id);
    if (!result.ok) {
      return NextResponse.json(
        {
          error:
            "この取り込みは既に取り消されたか、後から別の取り込みが行われています。画面を更新してください。",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    return errorResponse("DELETE", err);
  }
}
