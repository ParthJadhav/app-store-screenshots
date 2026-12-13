import { NextResponse } from "next/server";
import { projectRevision, readProjectFile } from "@/lib/project-file";

export const dynamic = "force-dynamic";

/**
 * The project file's current revision, without its contents. The editor polls
 * this to notice a write by an agent, a script or another tab, so the reply
 * stays a few bytes however large the project is.
 */
export async function GET() {
  try {
    return NextResponse.json(
      { ok: true, revision: projectRevision(await readProjectFile()) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
