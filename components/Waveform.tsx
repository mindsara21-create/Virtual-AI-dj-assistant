"use client";

import { useEffect, useRef } from "react";

export default function Waveform({
  peaks,
  position,
  duration,
  cue,
  onSeek,
}: {
  peaks: number[];
  position: number;
  duration: number;
  cue: number | null;
  onSeek: (seconds: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const n = peaks.length;
    const progress = duration > 0 ? position / duration : 0;

    if (n === 0) {
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      ctx.font = "11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Load a track to see the waveform", w / 2, h / 2 + 4);
      return;
    }

    const barW = w / n;
    for (let i = 0; i < n; i++) {
      const amp = Math.max(1, peaks[i] * (h - 6));
      ctx.fillStyle = i / n < progress ? "#a855f7" : "rgba(255,255,255,0.28)";
      ctx.fillRect(i * barW, (h - amp) / 2, Math.max(1, barW - 0.5), amp);
    }

    if (cue !== null && duration > 0) {
      ctx.fillStyle = "#facc15";
      ctx.fillRect((cue / duration) * w - 1, 0, 2, h);
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(progress * w - 1, 0, 2, h);
  }, [peaks, position, duration, cue]);

  return (
    <canvas
      ref={ref}
      className="h-16 w-full cursor-pointer rounded-lg bg-black/40"
      onClick={(e) => {
        if (duration <= 0) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onSeek(((e.clientX - rect.left) / rect.width) * duration);
      }}
    />
  );
}