"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Lock, Unlock, Ghost, FileQuestion, ShieldAlert, ArrowLeft } from "lucide-react";

import SecureMessageDisplay from "@/components/SecureMessageDisplay";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { decryptMessage, importKeyB64 } from "@/lib/crypto";

type Phase =
  | "fetching" // loading ciphertext from API
  | "locked" // fetched + key imported locally, waiting for user to reveal
  | "error" // burned / expired / bad link / decryption failure

/**
 * /r/[id] — the recipient page.
 *
 * Flow:
 *  1. Extract short id from route params and the AES key from window.location.hash
 *     (the fragment is never sent to the server).
 *  2. Fetch the encrypted payload from GET /api/notes/[id]. The server marks it
 *     as viewed atomically — this fetch burns the note exactly once.
 *  3. Show an animated "Locked Vault". On "Reveal Message", framer-motion animates
 *     the padlock unlocking, the vault scaling/fading away, and then decrypts
 *     locally and hands the plaintext to SecureMessageDisplay, which types the
 *     text onto a canvas character-by-character (typewriter effect).
 *  4. If the note was already viewed/expired (404) or anything fails, show the
 *     "Gone with the ghost" empty state.
 */
export default function ReadNotePage() {
  const [phase, setPhase] = useState<Phase>("fetching");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [notFound, setNotFound] = useState(false);

  // Ciphertext held in a ref so it never becomes render state and can be
  // nulled out immediately after decryption.
  const cipherRef = useRef<string | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        // short id is the last path segment (e.g. /r/abc123 -> abc123)
        const shortId = window.location.pathname
          .split("/")
          .filter(Boolean)
          .pop();
        const hashParams = new URLSearchParams(
          window.location.hash.replace(/^#/, "")
        );
        const keyB64 = hashParams.get("key");

        if (!shortId) throw new Error("Missing note id.");
        if (!keyB64)
          throw new Error(
            "Decryption key missing from the URL. Make sure you're using the full share link (it includes #key=...)."
          );

        const res = await fetch(`/api/notes/${encodeURIComponent(shortId)}`, {
          cache: "no-store",
        });

        if (res.status === 404) {
          if (!cancelled) {
            setNotFound(true);
            setErrorMsg(
              "This note has already been read, has expired, or never existed."
            );
            setPhase("error");
          }
          return;
        }
        if (!res.ok) throw new Error("Failed to fetch note from the server.");

        const data = await res.json();

        // Strip the key from the URL/history ASAP so it stops being visible
        // and isn't captured by screenshots of the address bar later.
        history.replaceState(null, "", window.location.pathname);

        // Import the key & keep the ciphertext ready — but DON'T decrypt yet.
        // Decryption only happens when the user explicitly clicks Reveal.
        const key = await importKeyB64(decodeURIComponent(keyB64));
        keyRef.current = key;
        cipherRef.current = data.encryptedContent ?? data.encrypted_content;

        if (!cipherRef.current) throw new Error("Malformed server response.");

        if (!cancelled) setPhase("locked");
      } catch (e) {
        if (cancelled) return;
        setErrorMsg(e instanceof Error ? e.message : "Something went wrong.");
        setPhase("error");
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Decrypt on demand (only when the user clicks Reveal), then burn local copies. */
  async function handleReveal() {
    if (!cipherRef.current || !keyRef.current) return;
    setRevealing(true);
    try {
      const text = await decryptMessage(cipherRef.current, keyRef.current);
      // Wipe references — the ciphertext/key shouldn't linger after decryption.
      cipherRef.current = null;
      keyRef.current = null;
      setPlaintext(text);
    } catch {
      cipherRef.current = null;
      keyRef.current = null;
      setErrorMsg(
        "Decryption failed — the key in this link doesn't match the note."
      );
      setNotFound(false);
      setPhase("error");
    }
  }

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-background p-4">
      {/* faint ambient glow */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.08),transparent_60%)]" />

      <AnimatePresence mode="wait">
        {phase === "fetching" && (
          <motion.div
            key="fetching"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col items-center gap-4"
          >
            <motion.div
              animate={{ y: [0, -10, 0], opacity: [0.6, 1, 0.6] }}
              transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
            >
              <Ghost className="h-14 w-14 text-indigo-400" />
            </motion.div>
            <p className="text-sm text-muted-foreground animate-pulse">
              Retrieving your ghost note…
            </p>
          </motion.div>
        )}

        {phase === "locked" && !plaintext && (
          <motion.div
            key="vault"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={
              revealing
                ? { opacity: 0, scale: 1.15, filter: "blur(8px)" }
                : { opacity: 1, scale: 1, filter: "blur(0px)" }
            }
            exit={{ opacity: 0, scale: 1.15, filter: "blur(8px)" }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-md"
          >
            <Card className="border-border/60 shadow-xl">
              <CardContent className="flex flex-col items-center gap-6 p-10 text-center">
                {/* Padlock: morphs Lock -> Unlock and shakes open on reveal */}
                <motion.div
                  className="relative flex h-24 w-24 items-center justify-center rounded-full bg-indigo-500/10 ring-1 ring-indigo-500/30"
                  animate={
                    revealing
                      ? { scale: [1, 1.15, 0.9], rotate: [0, -6, 8, 0] }
                      : { scale: 1, rotate: 0, y: [0, -3, 0] }
                  }
                  transition={
                    revealing
                      ? { duration: 0.55 }
                      : { repeat: Infinity, duration: 2.4, ease: "easeInOut" }
                  }
                >
                  <AnimatePresence mode="wait">
                    {!revealing ? (
                      <motion.span
                        key="lock"
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 1.6, opacity: 0, rotate: 25 }}
                        transition={{ duration: 0.3 }}
                      >
                        <Lock className="h-10 w-10 text-indigo-400" />
                      </motion.span>
                    ) : (
                      <motion.span
                        key="unlock"
                        initial={{ scale: 0.4, opacity: 0, rotate: -25 }}
                        animate={{ scale: 1, opacity: 1, rotate: 0 }}
                        transition={{ delay: 0.15, duration: 0.35 }}
                      >
                        <Unlock className="h-10 w-10 text-emerald-400" />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.div>

                <div className="space-y-2">
                  <h1 className="text-2xl font-semibold tracking-tight">
                    A sealed message awaits
                  </h1>
                  <p className="text-sm text-muted-foreground">
                    This note can only be opened{" "}
                    <span className="font-medium text-foreground">once</span>.
                    The moment you reveal it, it burns forever.
                  </p>
                </div>

                <Button
                  size="lg"
                  onClick={handleReveal}
                  disabled={revealing}
                  className="w-full gap-2"
                >
                  {revealing ? "Unlocking…" : "Reveal Message"}
                  {!revealing && <Unlock className="h-4 w-4" />}
                </Button>

                <p className="flex items-center gap-1.5 text-xs text-muted-foreground/70">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Copying, selecting, printing &amp; screenshots are blocked.
                </p>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {phase === "locked" && plaintext && (
          <motion.div
            key="message"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="flex w-full flex-col items-center gap-5"
          >
            <div className="text-center">
              <h1 className="text-xl font-semibold tracking-tight">
                🔓 Decrypted — view it now
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                This message self-destructs once you leave this page.
              </p>
            </div>

            {/* Canvas rendering with cinematic typewriter effect */}
            <SecureMessageDisplay message={plaintext} typewriter msPerChar={24} />
          </motion.div>
        )}

        {phase === "error" && (
          <motion.div
            key="ghost"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            className="w-full max-w-md"
          >
            <Card className="border-border/60 shadow-xl">
              <CardContent className="flex flex-col items-center gap-5 p-10 text-center">
                {/* Floating ghost with pulsing spectral aura + rising wisps */}
                <div className="relative flex h-28 w-28 items-center justify-center">
                  <motion.div
                    className="absolute inset-0 rounded-full bg-indigo-500/10"
                    animate={{ scale: [1, 1.25, 1], opacity: [0.5, 0.15, 0.5] }}
                    transition={{ repeat: Infinity, duration: 3, ease: "easeInOut" }}
                  />
                  <motion.div
                    animate={{ y: [0, -8, 0], rotate: [-2, 2, -2] }}
                    transition={{
                      repeat: Infinity,
                      duration: 3.2,
                      ease: "easeInOut",
                    }}
                  >
                    {notFound ? (
                      <Ghost className="h-14 w-14 text-indigo-300/80" />
                    ) : (
                      <FileQuestion className="h-14 w-14 text-amber-400/80" />
                    )}
                  </motion.div>
                  {[0, 1, 2].map((i) => (
                    <motion.span
                      key={i}
                      className="absolute h-1.5 w-1.5 rounded-full bg-indigo-300/40"
                      style={{ left: `${28 + i * 22}%`, top: "60%" }}
                      animate={{ y: [-4, -34], opacity: [0, 0.8, 0] }}
                      transition={{
                        repeat: Infinity,
                        duration: 2.4,
                        delay: i * 0.7,
                        ease: "easeOut",
                      }}
                    />
                  ))}
                </div>

                <div className="space-y-2">
                  <h1 className="text-2xl font-semibold tracking-tight">
                    Gone with the ghost 👻
                  </h1>
                  <p className="max-w-sm text-sm text-muted-foreground">
                    {errorMsg}
                  </p>
                </div>

                <Button variant="outline" asChild className="gap-2">
                  <Link href="/">
                    <ArrowLeft className="h-4 w-4" />
                    Create your own secret note
                  </Link>
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
