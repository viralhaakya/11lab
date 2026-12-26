import { useMemo, useState } from 'react';
import { Download, Play, RotateCcw, Search, Trash2 } from 'lucide-react';
import { formatBytes, formatTimecode } from '../lib/audioExport';
import { GeneratedTake } from '../types';

interface HistoryExportsViewProps {
  takes: GeneratedTake[];
  activeTrackId?: string;
  onPlayTake: (take: GeneratedTake) => void;
  onExportTake: (take: GeneratedTake) => void;
  onRestoreTake: (take: GeneratedTake) => void;
  onDeleteTake: (takeId: string) => void;
  onGoToStudio: () => void;
}

export function HistoryExportsView({
  takes,
  activeTrackId,
  onPlayTake,
  onExportTake,
  onRestoreTake,
  onDeleteTake,
  onGoToStudio,
}: HistoryExportsViewProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return takes;
    return takes.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.text.toLowerCase().includes(q) ||
        t.voiceName.toLowerCase().includes(q) ||
        t.emotionLabel.toLowerCase().includes(q)
    );
  }, [takes, search]);

  const totalDurationSec = useMemo(
    () => takes.reduce((acc, t) => acc + (t.durationSec || 0), 0),
    [takes]
  );

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Takes &amp; Exports
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Every synthesized voice-over is saved locally in your browser so you can replay, refine, or master for export anytime.
          </p>
        </div>
        <div className="font-mono text-xs text-slate-500 tabular-nums">
          {takes.length} takes · {formatTimecode(totalDurationSec)} total audio
        </div>
      </div>

      {/* Search */}
      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search script, title, voice, or emotion..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#1D4ED8]"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
          <p className="text-sm font-semibold text-slate-900">
            {takes.length === 0 ? 'No voice-overs generated yet' : 'No matching takes found'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {takes.length === 0
              ? 'Generate your first Hindi or English take in the Speech Studio to play and export it in studio quality.'
              : 'Try a different search keyword.'}
          </p>
          {takes.length === 0 && (
            <button
              type="button"
              onClick={onGoToStudio}
              className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Open Speech Studio
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 pl-5 pr-3">Take</th>
                  <th className="px-3 py-3">Voice</th>
                  <th className="px-3 py-3">Emotion</th>
                  <th className="px-3 py-3 text-right">Duration</th>
                  <th className="px-3 py-3 text-right">Size</th>
                  <th className="px-3 py-3">Created</th>
                  <th className="py-3 pl-3 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((take) => {
                  const isActive = activeTrackId === take.id;
                  return (
                    <tr
                      key={take.id}
                      className={`transition hover:bg-slate-50/80 ${
                        isActive ? 'bg-[#1D4ED8]/[0.03]' : ''
                      }`}
                    >
                      <td className="max-w-[340px] py-3.5 pl-5 pr-3">
                        <p className="truncate font-semibold text-slate-900">{take.title}</p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500">
                          {take.text.replace(/\s+/g, ' ')}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-slate-700 font-medium">
                        {take.mode === 'dialogue' ? 'Multi-Speaker' : take.voiceName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-slate-600">
                        {take.emotionLabel}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-slate-600 tabular-nums">
                        {formatTimecode(take.durationSec)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-slate-500 tabular-nums">
                        {formatBytes(take.sizeBytes)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-slate-500 tabular-nums">
                        {new Date(take.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="whitespace-nowrap py-3.5 pl-3 pr-5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onPlayTake(take)}
                            title="Play take"
                            aria-label={`Play ${take.title}`}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
                          >
                            <Play className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRestoreTake(take)}
                            title="Load into Speech Studio"
                            aria-label={`Load ${take.title} into studio`}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportTake(take)}
                            title="Export WAV / MP3"
                            aria-label={`Export ${take.title}`}
                            className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-800 transition hover:bg-slate-50 cursor-pointer"
                          >
                            <Download className="h-3 w-3" />
                            Export
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTake(take.id)}
                            title="Delete take"
                            aria-label={`Delete ${take.title}`}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
