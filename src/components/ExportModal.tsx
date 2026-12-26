import { useEffect, useRef, useState } from 'react';
import { Check, Download, Loader2, Play, Square, X } from 'lucide-react';
import { EXPORT_FORMATS, MASTERING_OPTIONS } from '../data/presets';
import {
  encodeWavBlob,
  exportAudioFile,
  formatBytes,
  renderMasteredBuffer,
} from '../lib/audioExport';
import { ExportFormat, MasteringPreset } from '../types';
import { ActiveAudioTrack } from './WaveformPlayer';

interface ExportModalProps {
  track: ActiveAudioTrack | null;
  onClose: () => void;
}

export function ExportModal({ track, onClose }: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>('wav-48-24');
  const [mastering, setMastering] = useState<MasteringPreset>('broadcast');
  const [normalize, setNormalize] = useState(true);
  const [speed, setSpeed] = useState(1.0);
  const [fileName, setFileName] = useState('vaani_voiceover');
  const [isExporting, setIsExporting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (track) {
      setFileName(track.title || 'vaani_voiceover');
      setExportStatus(null);
      setErrorMsg(null);
    }
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, [track]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (track) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [track, onClose]);

  if (!track) return null;

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    setIsPlayingPreview(false);
  };

  const handleAuditionMaster = async () => {
    if (isPlayingPreview) {
      stopPreview();
      return;
    }
    setIsPreviewing(true);
    setErrorMsg(null);
    try {
      const rendered = await renderMasteredBuffer(track.blob, {
        sampleRate: 44100,
        mastering,
        normalize,
        speed,
      });
      const previewBlob = encodeWavBlob(rendered, 16);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const url = URL.createObjectURL(previewBlob);
      previewUrlRef.current = url;
      if (previewAudioRef.current) {
        previewAudioRef.current.src = url;
        await previewAudioRef.current.play();
        setIsPlayingPreview(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to render audio preview.');
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleDownload = async () => {
    setIsExporting(true);
    setErrorMsg(null);
    setExportStatus(null);
    try {
      const result = await exportAudioFile(track.blob, {
        format,
        mastering,
        normalize,
        speed,
        fileNameBase: fileName,
      });
      setExportStatus(`Exported ${result.fileName} (${formatBytes(result.sizeBytes)})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          stopPreview();
          onClose();
        }
      }}
    >
      <audio
        ref={previewAudioRef}
        onEnded={() => setIsPlayingPreview(false)}
        onPause={() => setIsPlayingPreview(false)}
      />

      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Export High-Quality Audio
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {track.subtitle} · Apply studio mastering and encode lossless WAV or MP3
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close export dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-5 px-6 py-5">
          {/* File Name */}
          <div>
            <label htmlFor="export-filename" className="block text-xs font-medium text-slate-700">
              File Name
            </label>
            <input
              id="export-filename"
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="hindi_narration_master"
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 outline-none transition focus:border-[#1D4ED8] focus:bg-white focus:ring-2 focus:ring-[#1D4ED8]/15"
            />
          </div>

          {/* Format Selection */}
          <div>
            <p className="text-xs font-medium text-slate-700">Output Format</p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {EXPORT_FORMATS.map((opt) => {
                const active = format === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFormat(opt.value)}
                    className={`flex flex-col items-start rounded-lg border px-3.5 py-2.5 text-left transition cursor-pointer ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.04]'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <span className={`font-mono text-xs font-semibold tabular-nums ${active ? 'text-[#1D4ED8]' : 'text-slate-900'}`}>
                      {opt.label}
                    </span>
                    <span className="mt-0.5 text-[11px] text-slate-500">{opt.detail}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mastering DSP */}
          <div>
            <p className="text-xs font-medium text-slate-700">Studio Mastering Chain</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {MASTERING_OPTIONS.map((m) => {
                const active = mastering === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => {
                      stopPreview();
                      setMastering(m.value);
                    }}
                    className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition cursor-pointer ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-xs font-medium">{m.label}</span>
                    <span className={`mt-0.5 text-[11px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                      {m.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fine-tune Controls */}
          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="export-speed" className="font-medium text-slate-700">
                  Final Speed
                </label>
                <span className="font-mono text-slate-600 tabular-nums">{speed.toFixed(2)}x</span>
              </div>
              <input
                id="export-speed"
                type="range"
                min={0.8}
                max={1.35}
                step={0.05}
                value={speed}
                onChange={(e) => {
                  stopPreview();
                  setSpeed(Number(e.target.value));
                }}
                className="studio-slider mt-2 w-full"
              />
            </div>

            <label className="flex shrink-0 cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-700 sm:pl-4">
              <input
                type="checkbox"
                checked={normalize}
                onChange={(e) => {
                  stopPreview();
                  setNormalize(e.target.checked);
                }}
                className="h-4 w-4 rounded border-slate-300 accent-[#1D4ED8]"
              />
              <span>Peak Normalize (-1 dBFS)</span>
            </label>
          </div>

          {errorMsg && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {errorMsg}
            </p>
          )}

          {exportStatus && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <Check className="h-4 w-4 shrink-0" />
              <span className="truncate">{exportStatus}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-6 py-4 rounded-b-2xl">
          <button
            type="button"
            onClick={handleAuditionMaster}
            disabled={isPreviewing}
            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPreviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isPlayingPreview ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {isPlayingPreview ? 'Stop Preview' : 'Preview Master'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                stopPreview();
                onClose();
              }}
              className="rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-200/60 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={isExporting}
              className="flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {isExporting ? 'Mastering...' : 'Download File'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
