"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nanoid } from "nanoid";

interface SecureMessageDisplayProps {
  /** The decrypted message to render (drawn to canvas, never in the DOM as text). */
  message: string;
  /** Optional className for the outer container. */
  className?: string;
}

const FONT_STACK = "'Inter', 'Segoe UI', system-ui, sans-serif";
const FONT_SIZE = 18;
const LINE_HEIGHT = 30;
const PADDING_X = 24;
const PADDING_Y = 28;
const CANVAS_WIDTH = 640;

/**
 * SecureMessageDisplay
 *
 * Security features:
 * 1. Anti-copy / anti-select: `select-none`, plus handlers blocking
 *    contextmenu, copy, cut, selectstart, and Ctrl+C/V/P/S + PrintScreen.
 * 2. Page Visibility blur: when the tab is hidden or the window loses
 *    focus, the message is instantly blurred (and un-blurred on return).
 * 3. Canvas rendering: text is painted with ctx.fillText — it does not
 *    exist in the DOM, so it cannot be selected/copied via markup.
 *    Manual word-wrapping handles long text.
 * 4. Watermark: subtle repeating diagonal watermark drawn onto the
 *    canvas at low opacity with a per-session random viewer ID.
 */
export default function SecureMessageDisplay({
  message,
  className = "",
}: SecureMessageDisplayProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Stable per-component-instance random session id (regenerated on mount).
  const sessionId = useMemo(() => nanoid(10), []);
  const watermarkText = `CONFIDENTIAL - VIEWER ID: ${sessionId}`;

  // Page Visibility / focus blur state.
  const [isBlurred, setIsBlurred] = useState(false);

  /* ------------------------------------------------------------------ */
  /* Canvas rendering (text + manual wrapping + watermark overlay)       */
  /* ------------------------------------------------------------------ */
  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Hi-DPI support.
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;

    // --- Manual word wrap -------------------------------------------------
    ctx.font = `${FONT_SIZE}px ${FONT_STACK}`;
    const maxWidth = CANVAS_WIDTH - PADDING_X * 2;

    const wrapLine = (line: string): string[] => {
      const words = line.split(/\s+/).filter(Boolean);
      if (words.length === 0) return [""];
      const out: string[] = [];
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const candidate = `${current} ${words[i]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          out.push(current);
          current = words[i];
        }
      }
      out.push(current);
      return out;
    };

    // Handle explicit newlines first, then wrap each logical line.
    const lines: string[] = [];
    for (const rawLine of message.split("\n")) {
      lines.push(...wrapLine(rawLine));
    }

    const height = Math.max(lines.length * LINE_HEIGHT + PADDING_Y * 2, 160);

    canvas.width = Math.round(CANVAS_WIDTH * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${CANVAS_WIDTH}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(dpr, dpr);

    // --- Background ---------------------------------------------------------
    ctx.clearRect(0, 0, CANVAS_WIDTH, height);
    ctx.fillStyle = "#0f172a"; // slate-900-ish background
    ctx.fillRect(0, 0, CANVAS_WIDTH, height);

    // --- Message text ---------------------------------------------------------
    ctx.font = `${FONT_SIZE}px ${FONT_STACK}`;
    ctx.fillStyle = "#e2e8f0"; // slate-200
    ctx.textBaseline = "middle";
    lines.forEach((line, idx) => {
      ctx.fillText(line, PADDING_X, PADDING_Y + idx * LINE_HEIGHT + LINE_HEIGHT / 2);
    });

    // --- Diagonal repeating watermark (opacity 0.05) --------------------------
    ctx.save();
    ctx.globalAlpha = 0.05;
    ctx.fillStyle = "#ffffff";
    ctx.font = `bold 16px ${FONT_STACK}`;
    ctx.textBaseline = "alphabetic";

    // Rotate around canvas center and tile the watermark across a large area.
    ctx.translate(CANVAS_WIDTH / 2, height / 2);
    ctx.rotate(-Math.PI / 6); // -30 degrees
    ctx.translate(-CANVAS_WIDTH, -height); // overdraw to cover rotated bounds

    const stepX = 380;
    const stepY = 120;
    for (let y = 0; y < height * 2; y += stepY) {
      for (let x = 0; x < CANVAS_WIDTH * 2; x += stepX) {
        // Offset alternate rows for a brick-like pattern.
        const offset = (y / stepY) % 2 === 0 ? 0 : stepX / 2;
        ctx.fillText(watermarkText, x + offset, y);
      }
    }
    ctx.restore();
  }, [message, watermarkText]);

  useEffect(() => {
    renderCanvas();
  }, [renderCanvas]);

  /* ------------------------------------------------------------------ */
  /* Anti-copy / anti-select / keyboard blocking                         */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const blockEvent = (e: Event) => e.preventDefault();

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      // Block Ctrl/Cmd + C, V, P, S
      if ((e.ctrlKey || e.metaKey) && ["c", "v", "p", "s"].includes(key)) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
      // Block PrintScreen entirely
      if (key === "printscreen" || e.key === "PrintScreen") {
        e.preventDefault();
        // Best-effort: clear clipboard so a PrintScreen capture yields nothing.
        try {
          navigator.clipboard?.writeText("").catch(() => {});
        } catch {
          /* noop */
        }
        return false;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      // Some browsers only fire keyup for PrintScreen.
      if (e.key === "PrintScreen") {
        try {
          navigator.clipboard?.writeText("").catch(() => {});
        } catch {
          /* noop */
        }
      }
    };

    el.addEventListener("contextmenu", blockEvent);
    el.addEventListener("copy", blockEvent);
    el.addEventListener("cut", blockEvent);
    el.addEventListener("selectstart", blockEvent);
    el.addEventListener("dragstart", blockEvent);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("keyup", handleKeyUp, true);

    return () => {
      el.removeEventListener("contextmenu", blockEvent);
      el.removeEventListener("copy", blockEvent);
      el.removeEventListener("cut", blockEvent);
      el.removeEventListener("selectstart", blockEvent);
      el.removeEventListener("dragstart", blockEvent);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("keyup", handleKeyUp, true);
    };
  }, []);

  /* ------------------------------------------------------------------ */
  /* Page Visibility API + window blur/focus                             */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    const handleVisibility = () => {
      setIsBlurred(document.visibilityState !== "visible");
    };
    const handleBlur = () => setIsBlurred(true);
    const handleFocus = () => setIsBlurred(false);

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    // Sync initial state (e.g., mounted in a background tab).
    handleVisibility();

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */
  return (
    <div
      ref={containerRef}
      className={`relative inline-block max-w-full select-none rounded-xl border border-slate-800 bg-slate-950 shadow-lg ${className}`}
      style={{ userSelect: "none", WebkitUserSelect: "none" }}
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      role="note"
      aria-label="Secure confidential message (rendered as image)"
    >
      <canvas
        ref={canvasRef}
        className="block max-w-full rounded-xl transition-[filter] duration-75"
        style={{
          filter: isBlurred ? "blur(14px)" : "none",
          pointerEvents: "none",
        }}
        draggable={false}
        aria-hidden="true"
      />

      {/* Blur veil label shown while hidden/blurred */}
      {isBlurred && (
        <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-slate-950/60 backdrop-blur-sm">
          <span className="select-none text-sm font-medium tracking-wide text-slate-300">
            🔒 Message hidden — return to this tab to view
          </span>
        </div>
      )}
    </div>
  );
}
