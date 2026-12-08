"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  generateKey,
  exportKeyB64,
  encryptMessage,
  keyHashHex,
  buildShareUrl,
} from "@/lib/crypto";

const TTL_OPTIONS = [
  { label: "1 hour", seconds: 60 * 60 },
  { label: "24 hours", seconds: 24 * 60 * 60 },
  { label: "3 days", seconds: 3 * 24 * 60 * 60 },
  { label: "7 days", seconds: 7 * 24 * 60 * 60 },
];

export default function CreateNote() {
  const [content, setContent] = useState("");
  const [ttlSeconds, setTtlSeconds] = useState(TTL_OPTIONS[1].seconds);
  const [isGenerating, setIsGenerating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  /**
   * Generate Link flow (E2E):
   * 1. Generate a random AES-GCM key in the browser (window.crypto.subtle).
   * 2. Encrypt the note content locally — plaintext never leaves the tab.
   * 3. POST only the ciphertext + key hash to /api/notes, get the short ID.
   * 4. Build the share URL with the key in the fragment: /r/<id>#key=<base64>.
   *    Fragments are never sent to servers, so the key stays out of logs/DB.
   */
  async function handleGenerateLink() {
    const trimmed = content.trim();
    if (!trimmed) {
      toast.error("Please write a message first.");
      return;
    }

    setIsGenerating(true);
    try {
      // 1. Random AES-GCM 256-bit key (extractable so it can go in the URL hash)
      const key = await generateKey();
      const keyB64 = await exportKeyB64(key);

      // 2. Client-side AES-GCM encryption → base64(iv || ciphertext)
      const encryptedContent = await encryptMessage(trimmed, key);

      // SHA-256 of the key — server stores this for integrity only, never the key
      const keyHash = await keyHashHex(key);

      // 3. Save the encrypted payload, receive the short ID
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ encryptedContent, keyHash, ttlSeconds }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? `Server responded with ${res.status}`);
      }

      const { shortId } = (await res.json()) as { shortId: string };

      // 4. Final shareable URL — key appended as #key=<base64url-ish>
      const url = buildShareUrl(shortId, keyB64);
      setShareUrl(url);
      setCopied(false);
      setDialogOpen(true);
    } catch (e) {
      console.error("[CreateNote]", e);
      toast.error(
        e instanceof Error ? e.message : "Failed to generate secure link."
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleCopyLink() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      toast.success("Link copied to clipboard!");
    } catch {
      toast.error("Clipboard access denied — copy the link manually.");
    }
  }

  function handleReset() {
    setDialogOpen(false);
    setShareUrl(null);
    setContent("");
    setCopied(false);
  }

  return (
    <div className="w-full max-w-xl">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
      >
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">👻 GhostNote</CardTitle>
            <CardDescription>
              End-to-end encrypted, self-destructing messages. Your note is
              encrypted in this browser — the server only ever sees ciphertext.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write your secret message…"
              className="min-h-40 resize-none"
              maxLength={50_000}
            />

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Expires:</span>
              {TTL_OPTIONS.map((opt) => (
                <Button
                  key={opt.seconds}
                  type="button"
                  size="sm"
                  variant={ttlSeconds === opt.seconds ? "default" : "outline"}
                  onClick={() => setTtlSeconds(opt.seconds)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </CardContent>

          <CardFooter>
            <Button
              className="w-full"
              size="lg"
              onClick={handleGenerateLink}
              disabled={isGenerating || !content.trim()}
            >
              {isGenerating ? "Encrypting…" : "Generate Secure Link"}
            </Button>
          </CardFooter>
        </Card>
      </motion.div>

      {/* Share-link dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Your secure link is ready 🔐</DialogTitle>
            <DialogDescription>
              This link works <strong>exactly once</strong> and expires after the
              selected time. The decryption key lives only in the{" "}
              <code>#fragment</code> of the URL, which is never sent to our
              servers. Share it over a secure channel.
            </DialogDescription>
          </DialogHeader>

          <AnimatePresence>
            {shareUrl && (
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.2 }}
              >
                <div className="rounded-md border bg-muted/50 p-3">
                  <p className="break-all font-mono text-sm select-all">
                    {shareUrl}
                  </p>
                </div>
                <p className="mt-2 text-xs text-destructive">
                  ⚠️ Once opened, the message is destroyed. Anyone with this full
                  URL (including the key after the #) can read it — one time.
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={handleReset}>
              Create another
            </Button>
            <Button onClick={handleCopyLink}>
              {copied ? "✓ Copied!" : "Copy Link"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
