import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-server";


/**
 * GET /api/notes/[id]   (id = short_id from the URL)
 *
 * Burn-after-read semantics:
 *  - If the note doesn't exist, was already viewed, or has expired -> 404.
 *  - Otherwise atomically flip is_viewed = true and return the ciphertext.
 *    A second request for the same note always gets 404.
 *
 * Only the encrypted payload is ever returned; decryption happens client-side
 * using the key from the URL fragment (#key=...).
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Basic shape check on the short id (nanoid, 10 chars, URL-safe alphabet)
  if (!id || !/^[2-9A-Za-z]{10}$/.test(id)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const supabase = getSupabaseAdmin();

  // Atomic claim: update only rows that are still unviewed AND unexpired.
  // .select() returns the claimed row (or [] if someone beat us / it's dead).
  const { data, error } = await supabase
    .from("notes")
      .update({ is_viewed: true })
      .eq("short_id", id)
      .eq("is_viewed", false)
      .gt("expires_at", new Date().toISOString())
      .select("encrypted_content, expires_at");

  if (error) {
    console.error("[GET /api/notes/[id]] query failed:", error.message);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }

  const row = data?.[0];
  if (!row) {
    // Not found, already burned, or expired — indistinguishable on purpose.
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Best-effort: delete immediately after read so the ciphertext stops
  // existing at rest as soon as it has been consumed once.
  void supabase.from("notes").delete().eq("short_id", id);

  return NextResponse.json({
    encryptedContent: row.encrypted_content,
    expiresAt: row.expires_at,
  });
}
