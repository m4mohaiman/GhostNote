"use client";

import { useEffect, useState } from "react";
import SecureMessageDisplay from "@/components/SecureMessageDisplay";
import { decryptMessage, importKeyB64 } from "@/lib/crypto";

/**
 * /r/[id] — the recipient page.
 * Flow: fetch ciphertext from API -> pull key from URL fragment (never sent
 * to server) -> decrypt locally -> render in the secure canvas display.
 */
export default function ReadNotePage() {
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [plaintext, setPlaintext] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");

  useEffect(() => {
    async function load() {
      try {
        // short id is the last path segment; hash holds the AES key
        const shortId = window.location.pathname
          .split("/")
          .filter(Boolean)
          .pop();
        const params = new URLSearchParams(
          window.location.hash.replace(/^#/, "")
        );
        const keyB64 = params.get("key");

        if (!shortId) throw new Error("Missing note id");
        if (!keyB64)
          throw new Error(
            "Decryption key missing from URL. The link must include #key=..."
          );

        const res = await fetch(`/api/notes/${shortId}`, { cache: "no-store" });
        if (res.status === 404) {
          throw new Error(
            "This note has already been read, has expired, or never existed."
          );
        }
        if (!res.ok) throw new Error("Failed to fetch note");

        const data = await res.json();

        // Strip the key from the URL/history ASAP so it stops being visible
        // and isn't captured by screenshots of the address bar later.
        history.replaceState(null, "", window.location.pathname);

        const key = await importKeyB64(decodeURIComponent(keyB64));
        const text = await decryptMessage(data.encryptedContent, key);

        setPlaintext(text);
        setStatus("ok");
      } catch (e) {
        setErrorMsg(e instanceof Error ? e.message : "Something went wrong");
        setStatus("error");
      }
    }
    load();
  }, []);

  if (status === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <p className="text-muted-foreground animate-pulse">Decrypting…</p>
      </main>
    );
  }

  if (status === "error" || !plaintext) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-2 p-6 text-center">
        <span className="text-5xl">👻</span>
        <h1 className="text-2xl font-semibold">Gone with the ghost</h1>
        <p className="max-w-md text-muted-foreground">{errorMsg}</p>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <SecureMessageDisplay message={plaintext} />
    </main>
  );
}
