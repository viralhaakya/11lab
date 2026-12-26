import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  EMOTION_CATEGORIES,
  EMOTION_PRESETS,
  LANGUAGE_OPTIONS,
  PACE_OPTIONS,
  SCRIPT_STARTERS,
  VOCAL_CUES,
} from '../data/presets';
import {
  DialogueTurn,
  EmotionCategory,
  EmotionId,
  EmotionIntensity,
  LanguageCode,
  TtsModelId,
  TtsPace,
  VoiceProfile,
} from '../types';
import { formatEstimatedDuration } from '../lib/audioExport';
import { AgeRangeSlider } from './AgeRangeSlider';
import { VoiceAvatar } from './VoiceAvatar';

export interface GenerationProgress {
  currentChunk: number;
  totalChunks: number;
  percent: number;
  stage: string;
}

interface SpeechStudioViewProps {
  allVoices: VoiceProfile[];
  mode: 'single' | 'dialogue';
  setMode: (mode: 'single' | 'dialogue') => void;
  scriptText: string;
  setScriptText: (text: string) => void;
  title: string;
  setTitle: (title: string) => void;
  selectedVoiceId: string;
  setSelectedVoiceId: (id: string) => void;
  selectedEmotion: EmotionId;
  setSelectedEmotion: (e: EmotionId) => void;
  intensity: EmotionIntensity;
  setIntensity: (i: EmotionIntensity) => void;
  language: LanguageCode;
  setLanguage: (l: LanguageCode) => void;
  pace: TtsPace;
  setPace: (p: TtsPace) => void;
  styleNotes: string;
  setStyleNotes: (s: string) => void;
  model: TtsModelId;
  setModel: (m: TtsModelId) => void;
  dialogueTurns: DialogueTurn[];
  setDialogueTurns: React.Dispatch<React.SetStateAction<DialogueTurn[]>>;
  isGenerating: boolean;
  generationProgress?: GenerationProgress | null;
  onCancelGenerate?: () => void;
  onGenerate: () => void;
  onPreviewVoice: (voice: VoiceProfile, lang: 'hi' | 'pa' | 'en') => void;
  previewingVoiceId: string | null;
  onOpenCloneLab: () => void;
  errorMsg: string | null;
  clearError: () => void;
}

const INTENSITY_OPTIONS: Array<{ value: EmotionIntensity; label: string }> = [
  { value: 'subtle', label: 'Subtle' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'expressive', label: 'Expressive' },
  { value: 'theatrical', label: 'Theatrical' },
];

export function SpeechStudioView({
  allVoices,
  mode,
  setMode,
  scriptText,
  setScriptText,
  title,
  setTitle,
  selectedVoiceId,
  setSelectedVoiceId,
  selectedEmotion,
  setSelectedEmotion,
  intensity,
  setIntensity,
  language,
  setLanguage,
  pace,
  setPace,
  styleNotes,
  setStyleNotes,
  model,
  setModel,
  dialogueTurns,
  setDialogueTurns,
  isGenerating,
  generationProgress,
  onCancelGenerate,
  onGenerate,
  onPreviewVoice,
  previewingVoiceId,
  onOpenCloneLab,
  errorMsg,
  clearError,
}: SpeechStudioViewProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [voiceFilterCat, setVoiceFilterCat] = useState<'popular' | 'all' | 'cloned'>('all');
  const [voiceLangFilter, setVoiceLangFilter] = useState<'all' | 'Hindi' | 'Punjabi' | 'Hinglish' | 'English'>('all');
  const [voiceGenderFilter, setVoiceGenderFilter] = useState<'all' | 'Male' | 'Female'>('all');
  const [voiceAgeMin, setVoiceAgeMin] = useState(10);
  const [voiceAgeMax, setVoiceAgeMax] = useState(80);
  const [emotionCategory, setEmotionCategory] = useState<EmotionCategory>('all');
  const [enhancingAction, setEnhancingAction] = useState<string | null>(null);
  const [directorToast, setDirectorToast] = useState<string | null>(null);
  const [enhanceError, setEnhanceError] = useState<string | null>(null);

  const visibleEmotions = useMemo(() => {
    if (emotionCategory === 'all') return EMOTION_PRESETS;
    return EMOTION_PRESETS.filter((em) => em.category === emotionCategory);
  }, [emotionCategory]);

  const selectedVoice = useMemo(
    () => allVoices.find((v) => v.id === selectedVoiceId) || allVoices[0],
    [allVoices, selectedVoiceId]
  );

  const filteredMenuVoices = useMemo(() => {
    return allVoices.filter((v) => {
      if (voiceFilterCat === 'popular' && !v.isPopular) return false;
      if (voiceFilterCat === 'cloned' && !v.isCloned) return false;
      if (voiceLangFilter !== 'all' && !v.primaryLanguages.includes(voiceLangFilter)) return false;
      if (voiceGenderFilter !== 'all' && v.gender !== voiceGenderFilter) return false;
      const age = typeof v.age === 'number' ? v.age : 30;
      if (age < voiceAgeMin || age > voiceAgeMax) return false;
      return true;
    });
  }, [allVoices, voiceFilterCat, voiceLangFilter, voiceGenderFilter, voiceAgeMin, voiceAgeMax]);

  const clonedVoices = useMemo(() => filteredMenuVoices.filter((v) => v.isCloned), [filteredMenuVoices]);
  const popularVoices = useMemo(() => filteredMenuVoices.filter((v) => !v.isCloned && v.isPopular), [filteredMenuVoices]);
  const otherVoices = useMemo(() => filteredMenuVoices.filter((v) => !v.isCloned && !v.isPopular), [filteredMenuVoices]);

  const activeEmotion = useMemo(
    () => EMOTION_PRESETS.find((e) => e.id === selectedEmotion) || EMOTION_PRESETS[0],
    [selectedEmotion]
  );

  const charCount = mode === 'single' ? scriptText.length : dialogueTurns.reduce((s, t) => s + t.text.length, 0);
  const wordCount = useMemo(() => {
    const raw = mode === 'single' ? scriptText : dialogueTurns.map((t) => t.text).join(' ');
    const cleaned = raw.replace(/<[^>]+>|\|[^|]+\|/g, ' ').trim();
    return cleaned ? cleaned.split(/\s+/).length : 0;
  }, [mode, scriptText, dialogueTurns]);
  const isOverWordLimit = wordCount > 20000;
  const estSeconds = Math.max(0, Math.round((wordCount / 138) * 60));
  const estLabel = formatEstimatedDuration(estSeconds);
  const estChunkCount = useMemo(() => {
    if (mode !== 'single' || scriptText.length <= 3200) return 1;
    return Math.ceil(scriptText.length / 2800);
  }, [mode, scriptText.length]);

  const insertCue = (token: string) => {
    const el = textareaRef.current;
    if (!el || mode !== 'single') {
      setScriptText(`${scriptText}${scriptText && !scriptText.endsWith(' ') ? ' ' : ''}${token} `);
      return;
    }
    const start = el.selectionStart ?? scriptText.length;
    const end = el.selectionEnd ?? scriptText.length;
    const before = scriptText.slice(0, start);
    const after = scriptText.slice(end);
    const padLeft = before.length > 0 && !before.endsWith(' ') ? ' ' : '';
    const padRight = after.length > 0 && !after.startsWith(' ') ? ' ' : ' ';
    const next = `${before}${padLeft}${token}${padRight}${after}`;
    setScriptText(next);
    requestAnimationFrame(() => {
      const pos = start + padLeft.length + token.length + padRight.length;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const handleEnhanceScript = async (action: 'polish' | 'add_cues' | 'to_hindi' | 'to_punjabi' | 'to_hinglish' | 'to_english') => {
    if (!scriptText.trim()) return;
    setEnhancingAction(action);
    setEnhanceError(null);
    setDirectorToast(null);
    try {
      const res = await fetch('/api/script/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: scriptText,
          action,
          emotionLabel: activeEmotion.label,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not enhance script.');
      }
      setScriptText(data.script);
      if (action === 'to_hindi') setLanguage('hi-IN');
      if (action === 'to_punjabi') setLanguage('pa-IN');
      if (action === 'to_english') setLanguage('en-US');
      if (action === 'to_hinglish') setLanguage('auto');
      if (data.directorNote) {
        setDirectorToast(data.directorNote);
        setStyleNotes(data.directorNote);
      }
    } catch (err) {
      setEnhanceError(err instanceof Error ? err.message : 'Script enhancement failed.');
    } finally {
      setEnhancingAction(null);
    }
  };

  const addDialogueTurn = () => {
    const lastTurn = dialogueTurns[dialogueTurns.length - 1];
    const altVoice =
      allVoices.find((v) => v.id !== lastTurn?.voiceId) || allVoices[0];
    setDialogueTurns((prev) => [
      ...prev,
      {
        id: `turn-${Date.now()}`,
        speakerName: altVoice.name,
        voiceId: altVoice.id,
        emotion: 'neutral',
        text: '',
      },
    ]);
  };

  const updateTurn = (id: string, patch: Partial<DialogueTurn>) => {
    setDialogueTurns((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const next = { ...t, ...patch };
        if (patch.voiceId && !patch.speakerName) {
          const found = allVoices.find((v) => v.id === patch.voiceId);
          if (found) next.speakerName = found.name;
        }
        return next;
      })
    );
  };

  const removeTurn = (id: string) => {
    setDialogueTurns((prev) => (prev.length > 1 ? prev.filter((t) => t.id !== id) : prev));
  };

  const canGenerate =
    mode === 'single'
      ? scriptText.trim().length > 0
      : dialogueTurns.some((t) => t.text.trim().length > 0);

  return (
    <div className="mx-auto grid h-full max-w-[1380px] grid-cols-1 gap-6 lg:grid-cols-12 items-start">
      {/* Left: Script Composer */}
      <section className="flex flex-col rounded-2xl border border-slate-200 bg-white lg:col-span-7 xl:col-span-8">
        {/* Composer Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'single'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single Voice
            </button>
            <button
              type="button"
              onClick={() => setMode('dialogue')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'dialogue'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Dialogue / Podcast
            </button>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Untitled Take"
            aria-label="Take title"
            className="min-w-0 max-w-[240px] flex-1 rounded-md border border-transparent bg-transparent px-2.5 py-1 text-right text-xs font-medium text-slate-700 outline-none transition hover:border-slate-200 focus:border-[#1D4ED8] focus:bg-slate-50"
          />
        </div>

        {mode === 'single' ? (
          <>
            {/* Quick Sample Starters */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-2.5 bg-slate-50/50">
              <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap">Try script:</span>
              {SCRIPT_STARTERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setScriptText(s.text);
                    setLanguage(s.language);
                    setSelectedEmotion(s.emotion);
                    setTitle(s.label);
                  }}
                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Script Editor */}
            <div className="flex flex-col px-5 pt-5 pb-4">
              <textarea
                ref={textareaRef}
                value={scriptText}
                onChange={(e) => {
                  setScriptText(e.target.value);
                  if (errorMsg) clearError();
                }}
                rows={9}
                placeholder="Type or paste your Hindi (देवनागरी), Punjabi (ਪੰਜਾਬੀ), Hinglish, or English voice-over script here..."
                className="w-full resize-none bg-transparent text-[16px] leading-[1.75] text-slate-900 placeholder:text-slate-400 outline-none"
              />

              {/* Vocal Cues Strip */}
              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3.5">
                <span className="mr-1 text-[11px] font-medium text-slate-400 whitespace-nowrap">
                  Insert cue:
                </span>
                {VOCAL_CUES.map((cue) => (
                  <button
                    key={cue.token}
                    type="button"
                    onClick={() => insertCue(cue.token)}
                    title={`Insert ${cue.token}`}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#1D4ED8]/40 hover:bg-[#1D4ED8]/[0.05] hover:text-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {cue.label}
                  </button>
                ))}
              </div>
            </div>

            {/* AI Script Director Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleEnhanceScript('polish')}
                  disabled={Boolean(enhancingAction) || !scriptText.trim()}
                  className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {enhancingAction === 'polish' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3 text-[#1D4ED8]" />
                  )}
                  Polish Flow
                </button>
                <button
                  type="button"
                  onClick={() => handleEnhanceScript('add_cues')}
                  disabled={Boolean(enhancingAction) || !scriptText.trim()}
                  className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {enhancingAction === 'add_cues' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Wand2 className="h-3 w-3 text-slate-500" />
                  )}
                  Auto Emotions
                </button>
                <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => handleEnhanceScript('to_hindi')}
                  disabled={Boolean(enhancingAction) || !scriptText.trim()}
                  className="rounded-md px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {enhancingAction === 'to_hindi' ? 'Converting...' : 'To Hindi'}
                </button>
                <button
                  type="button"
                  onClick={() => handleEnhanceScript('to_punjabi')}
                  disabled={Boolean(enhancingAction) || !scriptText.trim()}
                  className="rounded-md px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {enhancingAction === 'to_punjabi' ? 'Converting...' : 'To Punjabi'}
                </button>
                <button
                  type="button"
                  onClick={() => handleEnhanceScript('to_hinglish')}
                  disabled={Boolean(enhancingAction) || !scriptText.trim()}
                  className="rounded-md px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {enhancingAction === 'to_hinglish' ? 'Converting...' : 'To Hinglish'}
                </button>
                <button
                  type="button"
                  onClick={() => handleEnhanceScript('to_english')}
                  disabled={Boolean(enhancingAction) || !scriptText.trim()}
                  className="rounded-md px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {enhancingAction === 'to_english' ? 'Converting...' : 'To English'}
                </button>
              </div>

              <div className={`flex items-center gap-2 font-mono text-[11px] tabular-nums whitespace-nowrap ${isOverWordLimit ? 'font-semibold text-red-600' : 'text-slate-500'}`}>
                <span>{wordCount.toLocaleString()} / 20,000 words</span>
                <span aria-hidden="true">·</span>
                <span>~{estLabel}</span>
                {estChunkCount > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#1D4ED8]">{estChunkCount} parts</span>
                  </>
                )}
              </div>
            </div>

            {directorToast && (
              <div className="border-t border-slate-100 bg-[#1D4ED8]/[0.04] px-5 py-2.5 text-xs text-slate-700">
                <span className="font-semibold text-[#1D4ED8]">Director note applied:</span> {directorToast}
              </div>
            )}
            {enhanceError && (
              <div className="border-t border-red-100 bg-red-50 px-5 py-2.5 text-xs text-red-700">
                {enhanceError}
              </div>
            )}
          </>
        ) : (
          /* Dialogue / Screenplay Mode */
          <div className="flex flex-col divide-y divide-slate-100">
            <div className="max-h-[420px] space-y-3 overflow-y-auto px-5 py-4">
              {dialogueTurns.map((turn, idx) => {
                const turnVoice = allVoices.find((v) => v.id === turn.voiceId) || allVoices[0];
                return (
                  <div
                    key={turn.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 transition focus-within:border-slate-300 focus-within:bg-white"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums w-5">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <VoiceAvatar voice={turnVoice} size="sm" />
                      <select
                        value={turn.voiceId}
                        onChange={(e) => {
                          const found = allVoices.find((v) => v.id === e.target.value);
                          updateTurn(turn.id, {
                            voiceId: e.target.value,
                            speakerName: found ? found.name : turn.speakerName,
                          });
                        }}
                        aria-label={`Voice for turn ${idx + 1}`}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 outline-none focus:border-[#1D4ED8]"
                      >
                        {allVoices.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} {v.isCloned ? '(Cloned)' : `· ${v.subtitle}`}
                          </option>
                        ))}
                      </select>

                      <select
                        value={turn.emotion}
                        onChange={(e) => updateTurn(turn.id, { emotion: e.target.value as EmotionId })}
                        aria-label={`Emotion for turn ${idx + 1}`}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 outline-none focus:border-[#1D4ED8]"
                      >
                        {EMOTION_PRESETS.map((em) => (
                          <option key={em.id} value={em.id}>
                            {em.label}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => removeTurn(turn.id)}
                        disabled={dialogueTurns.length <= 1}
                        aria-label="Remove line"
                        className="ml-auto flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-200/70 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <textarea
                      value={turn.text}
                      onChange={(e) => updateTurn(turn.id, { text: e.target.value })}
                      rows={2}
                      placeholder="Write this speaker's line in Hindi, Hinglish, or English... (supports |mhm|, |yeah|, <breath>, <laugh>)"
                      className="mt-2.5 w-full resize-none bg-transparent pl-7 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 outline-none"
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between px-5 py-3 bg-slate-50/60">
              <button
                type="button"
                onClick={addDialogueTurn}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Dialogue Line
              </button>
              <div className={`font-mono text-[11px] tabular-nums ${isOverWordLimit ? 'font-semibold text-red-600' : 'text-slate-500'}`}>
                {dialogueTurns.length} lines · {wordCount.toLocaleString()} / 20,000 words · ~{estLabel}
              </div>
            </div>
          </div>
        )}

        {/* Primary Generate Bar */}
        <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-4 rounded-b-2xl bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-900 truncate">
                {mode === 'dialogue'
                  ? 'Multi-speaker screenplay synthesis'
                  : `${selectedVoice.name} · ${activeEmotion.label}`}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                {estChunkCount > 1
                  ? `Long-form mode: auto-splits into ~${estChunkCount} seamless WAV parts & stitches into one file`
                  : `${model === 'gemini-3.8-flash-tts' ? 'Studio Expressive' : 'Fast Draft'} · Outputs lossless 24 kHz WAV (export up to 48 kHz / 24-bit or MP3 320 kbps)`}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isGenerating && generationProgress && generationProgress.totalChunks > 1 && onCancelGenerate && (
                <button
                  type="button"
                  onClick={onCancelGenerate}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={onGenerate}
                disabled={isGenerating || !canGenerate || isOverWordLimit}
                className="flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {generationProgress && generationProgress.totalChunks > 1
                      ? `Part ${generationProgress.currentChunk}/${generationProgress.totalChunks} (${generationProgress.percent}%)`
                      : 'Synthesizing...'}
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" />
                    Generate Voice-Over
                  </>
                )}
              </button>
            </div>
          </div>

          {isGenerating && generationProgress && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-600">
                <span>{generationProgress.stage}</span>
                <span className="font-mono tabular-nums">{generationProgress.percent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#1D4ED8] transition-all duration-300"
                  style={{ width: `${Math.max(4, generationProgress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {isOverWordLimit && (
            <p className="text-xs text-red-600">
              Your script has {wordCount.toLocaleString()} words. Please keep it within the 20,000-word limit.
            </p>
          )}
        </div>

        {errorMsg && (
          <div className="mx-5 mb-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Right: Studio Controls Inspector */}
      <aside className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5 xl:col-span-4">
        {/* Voice Selector */}
        {mode === 'single' && (
          <div className="relative">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-900">Voice</label>
              <button
                type="button"
                onClick={onOpenCloneLab}
                className="text-[11px] font-medium text-[#1D4ED8] hover:underline whitespace-nowrap cursor-pointer"
              >
                + Clone your voice
              </button>
            </div>

            <button
              type="button"
              onClick={() => setVoiceMenuOpen((o) => !o)}
              className="mt-2 flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-left transition hover:border-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              <VoiceAvatar voice={selectedVoice} size="md" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-slate-900">
                  {selectedVoice.name}
                  {selectedVoice.isCloned && (
                    <span className="ml-2 text-[11px] font-medium text-[#1D4ED8]">Cloned</span>
                  )}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {selectedVoice.subtitle} · {selectedVoice.accent}
                </p>
              </div>
              <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${voiceMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            <div className="mt-2 flex items-center justify-between px-0.5">
              <span className="truncate text-[11px] text-slate-500">
                {selectedVoice.register} · {selectedVoice.timbre}
              </span>
              <button
                type="button"
                onClick={() => {
                  const previewLang: 'hi' | 'pa' | 'en' =
                    language === 'pa-IN' || (selectedVoice.primaryLanguages[0] === 'Punjabi' && language !== 'hi-IN' && language !== 'en-US' && language !== 'en-GB' && language !== 'en-IN')
                      ? 'pa'
                      : language === 'hi-IN' || (language === 'auto' && selectedVoice.primaryLanguages.includes('Hindi'))
                        ? 'hi'
                        : 'en';
                  onPreviewVoice(selectedVoice, previewLang);
                }}
                disabled={previewingVoiceId === selectedVoice.id}
                className="flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-[#1D4ED8] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {previewingVoiceId === selectedVoice.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
                Audition
              </button>
            </div>

            {voiceMenuOpen && (
              <div className="absolute left-0 right-0 top-[76px] z-30 rounded-xl border border-slate-200 bg-white shadow-xl">
                {/* Inline Voice Filters: Popular / Gender / Age Range */}
                <div className="space-y-2.5 border-b border-slate-100 bg-slate-50/70 p-3 rounded-t-xl">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex gap-1 rounded-md bg-slate-200/70 p-0.5">
                      {(['popular', 'all', 'cloned'] as const).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setVoiceFilterCat(c)}
                          className={`rounded px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
                            voiceFilterCat === c ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {c === 'popular' ? 'Popular' : c === 'cloned' ? 'Cloned' : 'All'}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-1 rounded-md bg-slate-200/70 p-0.5">
                      {(['all', 'Male', 'Female'] as const).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setVoiceGenderFilter(g)}
                          className={`rounded px-2 py-1 text-[10px] font-semibold transition cursor-pointer ${
                            voiceGenderFilter === g ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {g === 'all' ? 'Any' : g === 'Male' ? 'M' : 'F'}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Language Filter Strip */}
                  <div className="flex flex-wrap gap-1 rounded-md bg-slate-200/70 p-0.5">
                    {(['all', 'Hindi', 'Punjabi', 'Hinglish', 'English'] as const).map((langOpt) => (
                      <button
                        key={langOpt}
                        type="button"
                        onClick={() => setVoiceLangFilter(langOpt)}
                        className={`flex-1 rounded px-1.5 py-1 text-[10px] font-semibold transition whitespace-nowrap cursor-pointer ${
                          voiceLangFilter === langOpt ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {langOpt === 'all' ? 'All Lang' : langOpt}
                      </button>
                    ))}
                  </div>

                  <AgeRangeSlider
                    compact
                    min={10}
                    max={80}
                    valueMin={voiceAgeMin}
                    valueMax={voiceAgeMax}
                    onChange={(lo, hi) => {
                      setVoiceAgeMin(lo);
                      setVoiceAgeMax(hi);
                    }}
                  />
                </div>

                <div className="max-h-72 overflow-y-auto p-1.5">
                  {filteredMenuVoices.length === 0 ? (
                    <p className="px-3 py-6 text-center text-xs text-slate-500">
                      No voices match this language, gender &amp; age range.
                    </p>
                  ) : (
                    <>
                      {clonedVoices.length > 0 && (
                        <>
                          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold text-slate-400">
                            Your Cloned Voices
                          </p>
                          {clonedVoices.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                setSelectedVoiceId(v.id);
                                setVoiceMenuOpen(false);
                              }}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                                v.id === selectedVoice.id ? 'bg-[#1D4ED8]/[0.06]' : 'hover:bg-slate-50'
                              }`}
                            >
                              <VoiceAvatar voice={v} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-slate-900">{v.name}</p>
                                <p className="truncate text-[11px] text-slate-500 tabular-nums">
                                  {v.gender} · {v.age} yrs · {v.accent}
                                </p>
                              </div>
                            </button>
                          ))}
                          <div className="my-1 border-t border-slate-100" />
                        </>
                      )}

                      {popularVoices.length > 0 && (
                        <>
                          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold text-[#1D4ED8]">
                            Popular Voices
                          </p>
                          {popularVoices.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                setSelectedVoiceId(v.id);
                                setVoiceMenuOpen(false);
                              }}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                                v.id === selectedVoice.id ? 'bg-[#1D4ED8]/[0.06]' : 'hover:bg-slate-50'
                              }`}
                            >
                              <VoiceAvatar voice={v} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-slate-900">{v.name}</p>
                                <p className="truncate text-[11px] text-slate-500 tabular-nums">
                                  {v.gender} · {v.age} yrs · {v.subtitle}
                                </p>
                              </div>
                            </button>
                          ))}
                        </>
                      )}

                      {otherVoices.length > 0 && (
                        <>
                          <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold text-slate-400">
                            More Speakers (Kids to Elders)
                          </p>
                          {otherVoices.map((v) => (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                setSelectedVoiceId(v.id);
                                setVoiceMenuOpen(false);
                              }}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition cursor-pointer ${
                                v.id === selectedVoice.id ? 'bg-[#1D4ED8]/[0.06]' : 'hover:bg-slate-50'
                              }`}
                            >
                              <VoiceAvatar voice={v} size="sm" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-slate-900">{v.name}</p>
                                <p className="truncate text-[11px] text-slate-500 tabular-nums">
                                  {v.gender} · {v.age} yrs · {v.subtitle}
                                </p>
                              </div>
                            </button>
                          ))}
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Emotion Grid with Everyday Categories */}
        {mode === 'single' && (
          <div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-900">Emotion &amp; Style</label>
              <span className="truncate text-[11px] font-medium text-[#1D4ED8]">
                {activeEmotion.label} · {activeEmotion.hindiCue}
              </span>
            </div>
            <div className="mt-2 flex gap-1 overflow-x-auto pb-1">
              {EMOTION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setEmotionCategory(cat.id)}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                    emotionCategory === cat.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div className="mt-2 grid max-h-[252px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
              {visibleEmotions.map((em) => {
                const active = selectedEmotion === em.id;
                return (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => setSelectedEmotion(em.id)}
                    title={em.shortDesc}
                    className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition cursor-pointer ${
                      active
                        ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.05]'
                        : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`text-xs font-medium leading-tight ${active ? 'text-[#1D4ED8]' : 'text-slate-900'}`}>
                      {em.label}
                    </span>
                    <span className="mt-0.5 text-[10px] text-slate-500 truncate w-full">
                      {em.hindiCue}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Intensity */}
        <div>
          <label className="text-xs font-semibold text-slate-900">Emotion Intensity</label>
          <div className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
            {INTENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setIntensity(opt.value)}
                className={`rounded-md py-1.5 text-[11px] font-medium transition whitespace-nowrap cursor-pointer ${
                  intensity === opt.value
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Language & Pace */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <div>
            <label htmlFor="studio-language" className="text-xs font-semibold text-slate-900">
              Language &amp; Accent
            </label>
            <select
              id="studio-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#1D4ED8] focus:bg-white"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="studio-pace" className="text-xs font-semibold text-slate-900">
              Speaking Pace
            </label>
            <select
              id="studio-pace"
              value={pace}
              onChange={(e) => setPace(e.target.value as TtsPace)}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-[#1D4ED8] focus:bg-white"
            >
              {PACE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Custom Director Notes */}
        <div>
          <label htmlFor="director-notes" className="text-xs font-semibold text-slate-900">
            Director Notes <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <textarea
            id="director-notes"
            value={styleNotes}
            onChange={(e) => setStyleNotes(e.target.value)}
            rows={2}
            placeholder="e.g., Soft smile on the opening line, deeper drop on the final phrase..."
            className="mt-1.5 w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-[#1D4ED8] focus:bg-white"
          />
        </div>

        {/* Synthesis Engine */}
        <div className="border-t border-slate-100 pt-4">
          <p className="text-xs font-semibold text-slate-900">Synthesis Engine</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setModel('gemini-3.8-flash-tts')}
              className={`rounded-lg border px-3 py-2 text-left transition cursor-pointer ${
                model === 'gemini-3.8-flash-tts'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <p className="text-xs font-semibold">Expressive Studio</p>
              <p className={`mt-0.5 text-[10px] ${model === 'gemini-3.8-flash-tts' ? 'text-slate-300' : 'text-slate-500'}`}>
                Voice design &amp; emotions
              </p>
            </button>
            <button
              type="button"
              onClick={() => setModel('gemini-3.8-flash-lite-tts')}
              disabled={mode === 'dialogue'}
              className={`rounded-lg border px-3 py-2 text-left transition disabled:opacity-40 cursor-pointer ${
                model === 'gemini-3.8-flash-lite-tts' && mode === 'single'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <p className="text-xs font-semibold">Fast Draft</p>
              <p className={`mt-0.5 text-[10px] ${model === 'gemini-3.8-flash-lite-tts' && mode === 'single' ? 'text-slate-300' : 'text-slate-500'}`}>
                Quick single-speaker read
              </p>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
