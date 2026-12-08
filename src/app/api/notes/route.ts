import { NextRequest, NextResponse } from "next/server";
import { customAlphabet } from "nanoid";
import { getSupabaseAdmin } from "@/lib/supabase-server";


/** URL-safe nanoid alphabet (no lookalikes: removed 0/O/l/I/1). */
const nanoId = customAlphabet(
  "23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ",
  10
);

const MAX_CONTENT_BYTES = 100_000; // ~100 KB cap on ciphertext payload
const MAX_TTL_MS = 7 * 24 * 60 * 60 * 1000; // longest lifetime: 7 days

/**
 * POST /api/notes
 *
 * E2E design: the CLIENT encrypts with AES-GCM (Web Crypto) and sends only the
 * base64 ciphertext payload + a SHA-256 hash of the key. The raw key never
 * reaches this server — it travels to the recipient via the URL fragment.
 *
 * Body: { encryptedContent: string, keyHash?: string, ttlSeconds?: number }
 * Returns: { shortId, expiresAt }
 */
export async function POST(req: NextRequest) {
  let body: {
    encryptedContent?: unknown;
    keyHash?: unknown;
    ttlSeconds?: unknown;
  };

  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { encryptedContent, keyHash, ttlSeconds } = body;

  // ---- validation ----
  if (typeof encryptedContent !== "string" || encryptedContent.length === 0) {
    return NextResponse.json(
      { error: "encryptedContent is required" },
      { status: 400 }
    );
  }
  if (encryptedContent.length > MAX_CONTENT_BYTES) {
    return NextResponse.json(
      { error: "Message too large (max ~100 KB)" },
      { status: 413 }
    );
  }
  if (keyHash !== undefined && typeof keyHash !== "string") {
    return NextResponse.json({ error: "Invalid keyHash" }, { status: 400 });
  }

  const ttl =
    typeof ttlSeconds === "number" && ttlSeconds > 0
      ? Math.min(ttlSeconds * 1000, MAX_TTL_MS)
      : 24 * 60 * 60 * 1000; // default: 24h

  const expiresAt = new Date(Date.now() + ttl).toISOString();
  const shortId = nanoId();

  const supabase = getSupabaseAdmin();
  const { error } = await supabase.from("notes").insert({
    short_id: shortId,
    encrypted_content: encryptedContent,
    encryption_key_hash: typeof keyHash === "string" ? keyHash : null,
    expires_at: expiresAt,
    is_viewed: false,
  });

  if (error) {
    console.error("[POST /api/notes] insert failed:", error.message);
    return NextResponse.json(
      { error: "Failed to store note" },
      { status: 500 }
    );
  }

  return NextResponse.json({ shortId, expiresAt }, { status: 201 });
}
