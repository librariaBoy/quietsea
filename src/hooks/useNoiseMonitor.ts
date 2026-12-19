import { useCallback, useEffect, useRef, useState } from 'react';
import type { NoiseState } from '../types';

export function useNoiseMonitor() {
  const [enabled, setEnabled] = useState(false);
  const [level, setLevel] = useState(0); // 0..100 normalized relative volume
  const [threshold, setThreshold] = useState(52);
  const [noiseState, setNoiseState] = useState<NoiseState>('quiet');
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const noisySinceRef = useRef<number | null>(null);
  const quietSinceRef = useRef<number | null>(null);
  const simulatedUntilRef = useRef<number>(0);
  const simulatedLevelRef = useRef<number>(0);
  const thresholdRef = useRef(threshold);
  thresholdRef.current = threshold;

  const stop = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      void ctxRef.current.close();
      ctxRef.current = null;
    }
    analyserRef.current = null;
    noisySinceRef.current = null;
    quietSinceRef.current = null;
    setEnabled(false);
    setLevel(0);
    setNoiseState('quiet');
  }, []);

  const updateStateFromLevel = useCallback((pct: number) => {
    const now = Date.now();
    const limit = thresholdRef.current;
    if (pct >= limit) {
      quietSinceRef.current = null;
      if (!noisySinceRef.current) noisySinceRef.current = now;
      const dur = now - noisySinceRef.current;
      setNoiseState(dur > 1800 ? 'noisy' : 'spike');
    } else {
      noisySinceRef.current = null;
      if (!quietSinceRef.current) quietSinceRef.current = now;
      if (now - quietSinceRef.current > 900) {
        setNoiseState('quiet');
      }
    }
  }, []);

  const start = useCallback(async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('当前浏览器不支持麦克风检测，可使用「试探声波」体验。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      streamRef.current = stream;
      ctxRef.current = ctx;
      analyserRef.current = analyser;
      setEnabled(true);

      const bins = new Uint8Array(analyser.frequencyBinCount);
      let smooth = 0;

      const tick = () => {
        if (!analyserRef.current) return;
        const now = Date.now();
        let pct: number;
        if (now < simulatedUntilRef.current) {
          pct = simulatedLevelRef.current;
        } else {
          analyserRef.current.getByteTimeDomainData(bins);
          let sumSq = 0;
          for (let i = 0; i < bins.length; i++) {
            const v = (bins[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / bins.length);
          const raw = Math.min(100, Math.round(rms * 360));
          smooth = smooth * 0.72 + raw * 0.28;
          pct = Math.round(smooth);
        }
        setLevel(pct);
        updateStateFromLevel(pct);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setError('未获得麦克风权限（不保存任何录音），可点击试探声波体验互动。');
      setEnabled(false);
    }
  }, [updateStateFromLevel]);

  const simulateSpike = useCallback((mode: 'spike' | 'noisy' = 'spike') => {
    const duration = mode === 'noisy' ? 4200 : 1900;
    simulatedUntilRef.current = Date.now() + duration;
    simulatedLevelRef.current = Math.min(96, thresholdRef.current + (mode === 'noisy' ? 30 : 22));
    setLevel(simulatedLevelRef.current);
    setNoiseState(mode);

    if (!enabled) {
      window.setTimeout(() => {
        if (Date.now() >= simulatedUntilRef.current - 50) {
          setLevel(0);
          setNoiseState('quiet');
        }
      }, duration + 100);
    }
  }, [enabled]);

  useEffect(() => () => stop(), [stop]);

  return {
    enabled,
    level,
    threshold,
    setThreshold,
    noiseState,
    error,
    start,
    stop,
    toggle: () => (enabled ? stop() : void start()),
    simulateSpike,
  };
}
