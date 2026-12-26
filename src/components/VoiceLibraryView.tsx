import { useMemo, useState } from 'react';
import { Loader2, Plus, Search, Trash2, Volume2 } from 'lucide-react';
import { VoiceProfile } from '../types';
import { AgeRangeSlider } from './AgeRangeSlider';
import { VoiceAvatar } from './VoiceAvatar';

interface VoiceLibraryViewProps {
  voices: VoiceProfile[];
  activeVoiceId: string;
  onUseVoice: (voiceId: string) => void;
  onPreviewVoice: (voice: VoiceProfile, lang: 'hi' | 'pa' | 'en') => void;
  previewingVoiceId: string | null;
  onDeleteVoice: (voiceId: string) => void;
  onOpenCloneLab: () => void;
}

type FilterKey = 'popular' | 'all' | 'cloned';
type LanguageFilter = 'all' | 'Hindi' | 'Punjabi' | 'Hinglish' | 'English';
type GenderFilter = 'all' | 'Male' | 'Female';

export function VoiceLibraryView({
  voices,
  activeVoiceId,
  onUseVoice,
  onPreviewVoice,
  previewingVoiceId,
  onDeleteVoice,
  onOpenCloneLab,
}: VoiceLibraryViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('popular');
  const [languageFilter, setLanguageFilter] = useState<LanguageFilter>('all');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('all');
  const [ageMin, setAgeMin] = useState(10);
  const [ageMax, setAgeMax] = useState(80);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return voices.filter((v) => {
      if (filter === 'popular' && !v.isPopular) return false;
      if (filter === 'cloned' && !v.isCloned) return false;
      if (languageFilter !== 'all' && !v.primaryLanguages.includes(languageFilter)) return false;
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false;
      const voiceAge = typeof v.age === 'number' ? v.age : 30;
      if (voiceAge < ageMin || voiceAge > ageMax) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        v.subtitle.toLowerCase().includes(q) ||
        v.accent.toLowerCase().includes(q) ||
        v.languageLabel.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.bestFor.toLowerCase().includes(q) ||
        (v.ageGroup || '').toLowerCase().includes(q)
      );
    });
  }, [voices, search, filter, languageFilter, genderFilter, ageMin, ageMax]);

  const popularCount = voices.filter((v) => v.isPopular).length;
  const clonedCount = voices.filter((v) => v.isCloned).length;

  const resetFilters = () => {
    setFilter('all');
    setLanguageFilter('all');
    setGenderFilter('all');
    setAgeMin(10);
    setAgeMax(80);
    setSearch('');
  };

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Voice Library
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Popular Hindi, Punjabi, Hinglish, and English speakers — male and female voices from age 10 to old age, plus your cloned profiles.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCloneLab}
          className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Clone New Voice
        </button>
      </div>

      {/* Category Tabs & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 p-1">
          {(
            [
              { id: 'popular', label: `Popular (${popularCount})` },
              { id: 'all', label: `All (${voices.length})` },
              { id: 'cloned', label: `Cloned (${clonedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search voice, language, age..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#1D4ED8]"
          />
        </div>
      </div>

      {/* Language + Gender + Age Range Slider Panel */}
      <div className="grid grid-cols-1 gap-5 rounded-2xl border border-slate-200 bg-white p-4 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-4">
          <p className="mb-2 text-xs font-medium text-slate-700">Language</p>
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'Hindi', 'Punjabi', 'Hinglish', 'English'] as const).map((langOpt) => (
              <button
                key={langOpt}
                type="button"
                onClick={() => setLanguageFilter(langOpt)}
                className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                  languageFilter === langOpt
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {langOpt === 'all' ? 'All' : langOpt}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-3 lg:border-l lg:border-slate-100 lg:pl-5">
          <p className="mb-2 text-xs font-medium text-slate-700">Gender</p>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'Male', 'Female'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenderFilter(g)}
                className={`rounded-md py-1.5 text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                  genderFilter === g
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {g === 'all' ? 'All' : g}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 lg:border-l lg:border-slate-100 lg:pl-5">
          <AgeRangeSlider
            min={10}
            max={80}
            valueMin={ageMin}
            valueMax={ageMax}
            onChange={(lo, hi) => {
              setAgeMin(lo);
              setAgeMax(hi);
            }}
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center">
          <p className="text-sm font-semibold text-slate-900">
            {filter === 'cloned' ? 'No cloned voices saved yet' : 'No voices match these filters'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {filter === 'cloned'
              ? 'Head to the Voice Clone Lab to record or upload a clean Hindi or English audio sample.'
              : 'Try widening the age slider, changing gender, or switching back to All voices.'}
          </p>
          {filter === 'cloned' ? (
            <button
              type="button"
              onClick={onOpenCloneLab}
              className="mt-4 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E40AF] cursor-pointer"
            >
              Open Voice Clone Lab
            </button>
          ) : (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((voice) => {
            const isSelected = voice.id === activeVoiceId;
            const isPreviewing = previewingVoiceId === voice.id;
            return (
              <article
                key={voice.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 transition ${
                  isSelected
                    ? 'border-[#1D4ED8]'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div>
                  <div className="flex items-start gap-3.5">
                    <VoiceAvatar voice={voice} size="lg" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="truncate text-base font-semibold text-slate-900">
                          {voice.name}
                        </h2>
                        {voice.isCloned ? (
                          <button
                            type="button"
                            onClick={() => onDeleteVoice(voice.id)}
                            title="Delete cloned voice"
                            aria-label={`Delete ${voice.name}`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : voice.isPopular ? (
                          <span className="text-[11px] font-medium text-[#1D4ED8] whitespace-nowrap">
                            Popular
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {voice.subtitle}
                        {voice.isCloned ? ' · Cloned' : ''}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-slate-400 tabular-nums">
                        {voice.gender} · {voice.age} yrs ({voice.ageGroup}) · {voice.languageLabel}
                      </p>
                    </div>
                  </div>

                  <p className="mt-4 text-xs leading-relaxed text-slate-600 line-clamp-2">
                    {voice.description}
                  </p>
                  <p className="mt-2.5 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-700">Accent:</span> {voice.accent} ·{' '}
                    <span className="font-medium text-slate-700">Best for:</span> {voice.bestFor}
                  </p>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {voice.primaryLanguages.includes('Punjabi') ? (
                      <button
                        type="button"
                        onClick={() => onPreviewVoice(voice, 'pa')}
                        disabled={isPreviewing}
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {isPreviewing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Volume2 className="h-3 w-3" />
                        )}
                        Punjabi
                      </button>
                    ) : null}
                    {voice.primaryLanguages.includes('Hindi') || voice.primaryLanguages.includes('Hinglish') ? (
                      <button
                        type="button"
                        onClick={() => onPreviewVoice(voice, 'hi')}
                        disabled={isPreviewing}
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {isPreviewing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Volume2 className="h-3 w-3" />
                        )}
                        Hindi
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onPreviewVoice(voice, 'en')}
                      disabled={isPreviewing}
                      className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {isPreviewing ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Volume2 className="h-3 w-3" />
                      )}
                      English
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onUseVoice(voice.id)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#1D4ED8]/10 text-[#1D4ED8]'
                        : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    {isSelected ? 'Selected' : 'Use in Studio'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
