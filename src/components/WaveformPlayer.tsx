import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { extractWaveformPeaks, formatBytes, formatTimecode } from '../lib/audioExport';

export interface ActiveAudioTrack {
  id: string;
  title: string;
  subtitle: string;
  blob: Blob;
  durationSec?: number;
  sizeBytes?: number;
  autoPlay?: boolean;
}

interface WaveformPlayerProps {
  track: ActiveAudioTrack | null;
  onExport?: (track: ActiveAudioTrack) => void;
  onClose?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

export function WaveformPlayer({ track, onExport, onClose }: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLooping, setIsLooping] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isDragging, setIsDragging] = useState(false);

  // Load new track Blob -> URL + real waveform peaks
  useEffect(() => {
    if (!track) {
      setObjectUrl(null);
      setPeaks([]);
      setIsPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      return;
    }

    const url = URL.createObjectURL(track.blob);
    setObjectUrl(url);
    setCurrentTime(0);
    setDuration(track.durationSec || 0);
    setIsPlaying(false);

    let cancelled = false;
    extractWaveformPeaks(track.blob, 96).then(({ peaks: p, durationSec }) => {
      if (cancelled) return;
      setPeaks(p);
      if (durationSec > 0) setDuration(durationSec);
    });

    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [track]);

  // Attach audio playback rate / volume / loop and autoplay if requested
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !objectUrl) return;
    audio.playbackRate = playbackRate;
    audio.loop = isLooping;
    audio.muted = isMuted;
    audio.volume = volume;
  }, [objectUrl, playbackRate, isLooping, isMuted, volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !objectUrl || !track?.autoPlay) return;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Browser may block autoplay without direct gesture
      });
    }
  }, [objectUrl, track?.autoPlay]);

  // Render crisp HiDPI canvas waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || peaks.length === 0) return;

    const draw = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const barCount = peaks.length;
      const gap = 2;
      const barWidth = Math.max(2, (rect.width - gap * (barCount - 1)) / barCount);
      const totalWidth = barCount * barWidth + (barCount - 1) * gap;
      const startX = (rect.width - totalWidth) / 2;
      const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
      const midY = rect.height / 2;
      const maxBarH = rect.height - 6;

      for (let i = 0; i < barCount; i++) {
        const x = startX + i * (barWidth + gap);
        const barProgress = (i + 0.5) / barCount;
        const amp = Math.max(0.1, peaks[i]);
        const h = Math.max(4, amp * maxBarH);
        ctx.fillStyle = barProgress <= progress ? '#1D4ED8' : '#CBD5E1';
        ctx.beginPath();
        const r = Math.min(1.5, barWidth / 2);
        ctx.roundRect(x, midY - h / 2, barWidth, h, r);
        ctx.fill();
      }

      // Playhead cursor
      if (progress > 0 && progress < 1) {
        const cursorX = startX + progress * totalWidth;
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(Math.round(cursorX) - 1, 1, 2, rect.height - 2);
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [peaks, currentTime, duration]);

  if (!track || !objectUrl) return null;

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  };

  const restart = () => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    setCurrentTime(0);
    audio.play().catch(() => {});
  };

  const seekFromClientX = (clientX: number) => {
    const container = containerRef.current;
    const audio = audioRef.current;
    if (!container || !audio || !duration) return;
    const rect = container.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrentTime(ratio * duration);
  };

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(next);
  };

  return (
    <div className="border-t border-slate-200 bg-white px-4 py-3 md:px-6 shadow-[0_-4px_20px_-8px_rgba(15,23,42,0.08)]">
      <audio
        ref={audioRef}
        src={objectUrl}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          if (!isLooping) setIsPlaying(false);
        }}
        onTimeUpdate={(e) => {
          if (!isDragging) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
            setDuration(e.currentTarget.duration);
          }
        }}
      />

      <div className="mx-auto flex max-w-[1380px] flex-wrap items-center gap-4 md:flex-nowrap md:gap-5">
        {/* Track Info */}
        <div className="flex min-w-0 items-center gap-3 md:w-56 md:shrink-0">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] cursor-pointer"
          >
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{track.title}</p>
            <p className="truncate text-xs text-slate-500">
              {track.subtitle}
              {track.sizeBytes ? ` · ${formatBytes(track.sizeBytes)}` : ''}
            </p>
          </div>
        </div>

        {/* Waveform Scrubber */}
        <div className="flex min-w-[200px] flex-1 items-center gap-3">
          <span className="w-10 shrink-0 text-right font-mono text-xs text-slate-500 tabular-nums">
            {formatTimecode(currentTime)}
          </span>
          <div
            ref={containerRef}
            role="slider"
            tabIndex={0}
            aria-label="Audio waveform scrubber"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onPointerDown={(e) => {
              setIsDragging(true);
              seekFromClientX(e.clientX);
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (isDragging) seekFromClientX(e.clientX);
            }}
            onPointerUp={(e) => {
              setIsDragging(false);
              e.currentTarget.releasePointerCapture(e.pointerId);
            }}
            onKeyDown={(e) => {
              const audio = audioRef.current;
              if (!audio) return;
              if (e.key === 'ArrowRight') {
                audio.currentTime = Math.min(duration, audio.currentTime + 2);
              } else if (e.key === 'ArrowLeft') {
                audio.currentTime = Math.max(0, audio.currentTime - 2);
              } else if (e.key === ' ') {
                e.preventDefault();
                togglePlay();
              }
            }}
            className="relative h-10 flex-1 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] rounded"
          >
            <canvas ref={canvasRef} className="h-full w-full" />
          </div>
          <span className="w-10 shrink-0 font-mono text-xs text-slate-500 tabular-nums">
            {formatTimecode(duration)}
          </span>
        </div>

        {/* Transport & Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={restart}
            title="Restart"
            aria-label="Restart playback"
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsLooping((prev) => !prev)}
            title="Loop playback"
            aria-label="Toggle loop"
            className={`flex h-8 w-8 items-center justify-center rounded-md transition cursor-pointer ${
              isLooping
                ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={cycleSpeed}
            title="Playback speed"
            className="h-8 rounded-md px-2 font-mono text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
          >
            {playbackRate}x
          </button>

          <div className="hidden items-center gap-1.5 pl-1 lg:flex">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              {isMuted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                setVolume(v);
                if (v > 0 && isMuted) setIsMuted(false);
              }}
              aria-label="Volume"
              className="studio-slider w-16"
            />
          </div>

          {onExport && (
            <button
              type="button"
              onClick={() => onExport(track)}
              className="ml-2 flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close player"
              className="ml-1 flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
