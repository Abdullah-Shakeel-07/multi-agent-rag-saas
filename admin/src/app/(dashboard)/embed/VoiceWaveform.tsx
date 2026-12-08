"use client";

import React, { useEffect, useRef } from "react";

const BAR_STEP = 5;
const SAMPLE_MS = 60;

/** Scrolling bars that follow the microphone volume (matches startWaveform in embed.js). */
export default function VoiceWaveform({ stream }: { stream: MediaStream }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const draw = canvas?.getContext("2d");
    if (!canvas || !draw || !window.AudioContext) return;

    const audio = new AudioContext();
    audio.resume().catch(() => {});
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const levels: number[] = [];
    let lastSample = 0;
    let frame = 0;

    const render = (now: number) => {
      frame = requestAnimationFrame(render);
      if (now - lastSample < SAMPLE_MS) return;
      lastSample = now;

      analyser.getByteTimeDomainData(samples);
      const power = samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0);
      levels.push(Math.min(1, Math.sqrt(power / samples.length) * 5));

      const { clientWidth: width, clientHeight: height } = canvas;
      const scale = window.devicePixelRatio || 1;
      canvas.width = width * scale;
      canvas.height = height * scale;
      draw.scale(scale, scale);
      draw.fillStyle = "#ef4444";
      const count = Math.floor(width / BAR_STEP);
      levels.splice(0, levels.length - Math.max(count, 1));
      for (let i = 0; i < count; i++) {
        const level = levels[levels.length - count + i] || 0;
        const bar = Math.max(2, level * height);
        draw.fillRect(i * BAR_STEP, (height - bar) / 2, 3, bar);
      }
    };
    frame = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frame);
      audio.close().catch(() => {});
    };
  }, [stream]);

  return <canvas ref={canvasRef} aria-hidden="true" style={{ flex: 1, minWidth: 0, width: 0, height: 24 }} />;
}
