import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Download,
  History,
  Loader2,
  Menu,
  Mic,
  Users,
  X,
} from 'lucide-react';
import {
  BUILTIN_VOICES,
  DEFAULT_DIALOGUE_TURNS,
  EMOTION_PRESETS,
  SCRIPT_STARTERS,
} from './data/presets';
import {
  applyVoiceEqMatch,
  base64ToBlob,
  blobToBase64,
  countWords,
  prepareSampleForCloning,
  splitScriptIntoChunks,
  stitchWavBlobs,
} from './lib/audioExport';
import {
  deleteClonedVoice,
  deleteGeneratedTake,
  getAllClonedVoices,
  getAllGeneratedTakes,
  getTakeAudioBlob,
  saveClonedVoice,
  saveGeneratedTake,
} from './lib/studioDb';
import {
  CloneJob,
  DialogueTurn,
  EmotionId,
  EmotionIntensity,
  GeneratedTake,
  LanguageCode,
  StudioView,
  TtsModelId,
  TtsPace,
  VoiceAnalysisResult,
  VoiceProfile,
} from './types';
import { ExportModal } from './components/ExportModal';
import { HistoryExportsView } from './components/HistoryExportsView';
import { GenerationProgress, SpeechStudioView } from './components/SpeechStudioView';
import { StartCloneJobParams, VoiceCloneLabView } from './components/VoiceCloneLabView';
import { VoiceLibraryView } from './components/VoiceLibraryView';
import { ActiveAudioTrack, WaveformPlayer } from './components/WaveformPlayer';

const NAV_ITEMS: Array<{ id: StudioView; label: string; icon: typeof Mic }> = [
  { id: 'studio', label: 'Speech Studio', icon: AudioLines },
  { id: 'clone', label: 'Voice Clone Lab', icon: Mic },
  { id: 'library', label: 'Voice Library', icon: Users },
  { id: 'history', label: 'Takes & Exports', icon: History },
];

function ageToGroup(age: number): VoiceProfile['ageGroup'] {
  if (age <= 12) return 'Child';
  if (age <= 19) return 'Teen';
  if (age <= 27) return 'Young Adult';
  if (age <= 44) return 'Adult';
  if (age <= 59) return 'Mature';
  if (age <= 71) return 'Senior';
  return 'Elder';
}

export default function App() {
  const [activeView, setActiveView] = useState<StudioView>('studio');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Persisted voices & history
  const [clonedVoices, setClonedVoices] = useState<VoiceProfile[]>([]);
  const [takes, setTakes] = useState<GeneratedTake[]>([]);

  // Background Voice Cloning Queue
  const [cloneJobs, setCloneJobs] = useState<CloneJob[]>([]);
  const [selectedCloneJobId, setSelectedCloneJobId] = useState<string | null>(null);

  // Studio composer state
  const [mode, setMode] = useState<'single' | 'dialogue'>('single');
  const [title, setTitle] = useState('Hindi Story');
  const [scriptText, setScriptText] = useState(SCRIPT_STARTERS[0].text);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('aarav');
  const [selectedEmotion, setSelectedEmotion] = useState<EmotionId>('warm_storyteller');
  const [intensity, setIntensity] = useState<EmotionIntensity>('expressive');
  const [language, setLanguage] = useState<LanguageCode>('hi-IN');
  const [pace, setPace] = useState<TtsPace>('natural');
  const [styleNotes, setStyleNotes] = useState('');
  const [model, setModel] = useState<TtsModelId>('gemini-3.8-flash-tts');
  const [dialogueTurns, setDialogueTurns] = useState<DialogueTurn[]>(DEFAULT_DIALOGUE_TURNS);

  // Async states & player
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTrack, setActiveTrack] = useState<ActiveAudioTrack | null>(null);
  const [exportTrack, setExportTrack] = useState<ActiveAudioTrack | null>(null);
  const [notice, setNotice] = useState<{ text: string; actionLabel?: string; onAction?: () => void } | null>(null);

  const previewCacheRef = useRef<Map<string, { blob: Blob; durationSec: number; sizeBytes: number }>>(new Map());
  const noticeTimerRef = useRef<number | null>(null);
  const cancelGenerateRef = useRef(false);

  const allVoices = useMemo(
    () => [...clonedVoices, ...BUILTIN_VOICES],
    [clonedVoices]
  );

  const activeCloneJobsCount = useMemo(
    () => cloneJobs.filter((j) => j.status === 'preparing' || j.status === 'analyzing').length,
    [cloneJobs]
  );
  const readyCloneJobsCount = useMemo(
    () => cloneJobs.filter((j) => j.status === 'ready').length,
    [cloneJobs]
  );

  useEffect(() => {
    Promise.all([getAllClonedVoices(), getAllGeneratedTakes()]).then(([v, t]) => {
      const normalized = v.map((voice) => {
        const safeAge = typeof voice.age === 'number' && Number.isFinite(voice.age) ? voice.age : 30;
        return {
          ...voice,
          age: safeAge,
          ageGroup: voice.ageGroup || ageToGroup(safeAge),
        };
      });
      setClonedVoices(normalized);
      setTakes(t);
    });
  }, []);

  const flashNotice = (text: string, actionLabel?: string, onAction?: () => void) => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setNotice({ text, actionLabel, onAction });
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
    }, 6000);
  };

  // Non-blocking background voice cloning runner (survives view switching!)
  const startCloneJob = (params: StartCloneJobParams): string => {
    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newJob: CloneJob = {
      id: jobId,
      sampleName: params.sampleName,
      sampleBlob: params.sampleBlob,
      sampleDurationSec: params.sampleDurationSec,
      samplePeaks: params.samplePeaks,
      status: 'preparing',
      stageLabel: 'Optimizing & measuring pitch...',
      startedAt: Date.now(),
      autoSaveEnabled: params.autoSaveEnabled,
      autoSaveName: params.autoSaveName || undefined,
      consentGiven: params.consentGiven,
    };

    setCloneJobs((prev) => [newJob, ...prev]);

    // Fire-and-forget async pipeline running independently in the background
    (async () => {
      try {
        let uploadBlob = params.sampleBlob;
        let uploadMime = params.sampleBlob.type || 'audio/webm';
        let acousticFeatures;

        try {
          const prepared = await prepareSampleForCloning(params.sampleBlob, 25);
          uploadBlob = prepared.optimizedBlob;
          uploadMime = prepared.mimeType;
          acousticFeatures = prepared.features;
        } catch (prepErr) {
          console.warn('[Audio optimization fallback]', prepErr);
        }

        setCloneJobs((prev) =>
          prev.map((j) =>
            j.id === jobId
              ? { ...j, status: 'analyzing', stageLabel: 'Profiling voice & transcribing...' }
              : j
          )
        );

        const audioBase64 = await blobToBase64(uploadBlob);
        const res = await fetch('/api/voice/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: uploadMime,
            fileName: params.sampleName,
            acousticFeatures,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Voice analysis failed.');
        }

        const analysis: VoiceAnalysisResult = {
          ...data,
          acousticFeatures: data.acousticFeatures || acousticFeatures,
        };

        if (params.autoSaveEnabled && params.consentGiven) {
          const cleanName = (params.autoSaveName || analysis.suggestedName || 'Cloned Voice').trim();
          const initials = cleanName
            .split(/\s+/)
            .map((p) => p[0])
            .join('')
            .slice(0, 2)
            .toUpperCase();
          const primaryLangs =
            Array.isArray(analysis.primaryLanguages) && analysis.primaryLanguages.length > 0
              ? analysis.primaryLanguages
              : (['Hindi', 'English'] as Array<'Hindi' | 'English' | 'Hinglish'>);

          const estimatedAge =
            typeof analysis.estimatedAge === 'number' && Number.isFinite(analysis.estimatedAge)
              ? Math.max(10, Math.min(80, Math.round(analysis.estimatedAge)))
              : 30;
          const profile: VoiceProfile = {
            id: `clone_${Date.now()}`,
            name: cleanName,
            subtitle: `${analysis.register || 'Custom'} · Cloned`,
            languageLabel: primaryLangs.join(' · '),
            primaryLanguages: primaryLangs,
            gender: analysis.gender,
            age: estimatedAge,
            ageGroup: analysis.ageGroup || ageToGroup(estimatedAge),
            baseVoice: analysis.recommendedBaseVoice || 'Kore',
            accent: analysis.accent || 'Natural Indian',
            register: analysis.register || 'Balanced Mid',
            timbre: analysis.timbre || 'Clear, warm studio tone',
            cadence: analysis.cadence || 'Natural conversational pacing',
            stylePrompt: analysis.stylePrompt || '',
            description: analysis.description || `Custom cloned voice modeled from ${params.sampleName}.`,
            bestFor: analysis.bestFor || 'Hindi & English voice-overs',
            defaultSampleTextHi: 'नमस्ते! यह मेरी क्लोन की गई आवाज़ का नया सैंपल है — हिंदी और इंग्लिश दोनों में पूरी भावनाओं के साथ।',
            defaultSampleTextPa: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ! ਇਹ ਮੇਰੀ ਕਲੋਨ ਕੀਤੀ ਆਵਾਜ਼ ਦਾ ਨਵਾਂ ਸੈਂਪਲ ਹੈ — ਪੰਜਾਬੀ ਵਿੱਚ ਪੂਰੀਆਂ ਭਾਵਨਾਵਾਂ ਦੇ ਨਾਲ।',
            defaultSampleTextEn: 'Hello! This is my newly cloned voice profile ready for expressive narration in both Hindi and English.',
            initials: initials || 'CV',
            isCloned: true,
            createdAt: Date.now(),
            sampleTranscript: analysis.transcript,
            sampleDurationSec: params.sampleDurationSec,
            sampleMimeType: params.sampleBlob.type,
            waveformPeaks: params.samplePeaks,
            hasReferenceSample: true,
            acousticTarget: analysis.acousticFeatures,
          };

          await saveClonedVoice(profile, params.sampleBlob);
          setClonedVoices((prev) => [profile, ...prev]);

          setCloneJobs((prev) =>
            prev.map((j) =>
              j.id === jobId
                ? {
                    ...j,
                    status: 'saved',
                    stageLabel: 'Saved to Library',
                    finishedAt: Date.now(),
                    analysis,
                    savedVoiceId: profile.id,
                  }
                : j
            )
          );

          flashNotice(`Voice "${profile.name}" cloned and saved.`, 'Use in Studio', () => {
            setSelectedVoiceId(profile.id);
            setActiveView('studio');
          });
        } else {
          setCloneJobs((prev) =>
            prev.map((j) =>
              j.id === jobId
                ? {
                    ...j,
                    status: 'ready',
                    stageLabel: 'Ready to review',
                    finishedAt: Date.now(),
                    analysis,
                  }
                : j
            )
          );

          flashNotice(
            `Voice profile "${analysis.suggestedName}" is ready.`,
            'Review Profile',
            () => {
              setSelectedCloneJobId(jobId);
              setActiveView('clone');
            }
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to analyze voice sample.';
        setCloneJobs((prev) =>
          prev.map((j) =>
            j.id === jobId
              ? {
                  ...j,
                  status: 'error',
                  stageLabel: 'Failed',
                  finishedAt: Date.now(),
                  errorMsg: message,
                }
              : j
          )
        );
        flashNotice(`Voice cloning failed: ${message}`);
      }
    })();

    return jobId;
  };

  const handleMarkJobSaved = (jobId: string, voice: VoiceProfile) => {
    setClonedVoices((prev) => [voice, ...prev]);
    setSelectedVoiceId(voice.id);
    setCloneJobs((prev) =>
      prev.map((j) =>
        j.id === jobId
          ? { ...j, status: 'saved', stageLabel: 'Saved to Library', savedVoiceId: voice.id }
          : j
      )
    );
    setActiveView('studio');
    flashNotice(`Saved "${voice.name}" and selected it in Speech Studio.`);
  };

  const handleDismissJob = (jobId: string) => {
    setCloneJobs((prev) => prev.filter((j) => j.id !== jobId));
    if (selectedCloneJobId === jobId) {
      setSelectedCloneJobId(null);
    }
  };

  const handleCancelGenerate = () => {
    cancelGenerateRef.current = true;
    setGenerationProgress((prev) => (prev ? { ...prev, stage: 'Stopping after current part...' } : null));
  };

  const handleGenerate = async () => {
    cancelGenerateRef.current = false;
    setIsGenerating(true);
    setGenerationProgress(null);
    setErrorMsg(null);
    try {
      const selectedVoice = allVoices.find((v) => v.id === selectedVoiceId) || allVoices[0];
      const emotionPreset = EMOTION_PRESETS.find((e) => e.id === selectedEmotion) || EMOTION_PRESETS[0];

      const totalWords =
        mode === 'single'
          ? countWords(scriptText)
          : countWords(dialogueTurns.map((t) => t.text).join(' '));
      if (totalWords > 20000) {
        throw new Error(`Script has ${totalWords.toLocaleString()} words. Maximum supported length is 20,000 words.`);
      }

      let finalBlob: Blob;
      let finalDurationSec = 0;
      let finalSampleRate = 24000;
      let finalSizeBytes = 0;
      let finalModelUsed = model;

      if (mode === 'single' && scriptText.trim().length > 3200) {
        // Smart long-form chunked synthesis up to 20,000 words with seamless PCM WAV stitching
        const chunks = splitScriptIntoChunks(scriptText, 2800);
        const synthesizedParts: Array<{ blob: Blob; pauseAfterSec: number }> = [];

        for (let i = 0; i < chunks.length; i++) {
          if (cancelGenerateRef.current) {
            throw new Error('Generation cancelled.');
          }
          const chunk = chunks[i];
          const percent = Math.round((i / chunks.length) * 100);
          setGenerationProgress({
            currentChunk: i + 1,
            totalChunks: chunks.length,
            percent,
            stage: `Synthesizing part ${i + 1} of ${chunks.length} (${countWords(chunk.text)} words)...`,
          });

          let data: { audioBase64?: string; mimeType?: string; modelUsed?: string; error?: string } | null = null;
          let lastErr: Error | null = null;

          // Retry once on transient hiccup / rate limit
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const res = await fetch('/api/tts/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  mode: 'single',
                  text: chunk.text,
                  baseVoice: selectedVoice.baseVoice,
                  personaStyle: selectedVoice.stylePrompt,
                  emotionPrompt: emotionPreset.directionPrompt,
                  intensity,
                  pace,
                  language,
                  styleNotes,
                  model,
                }),
              });
              const json = await res.json();
              if (!res.ok) {
                throw new Error(json.error || `Failed on part ${i + 1}`);
              }
              data = json;
              lastErr = null;
              break;
            } catch (err) {
              lastErr = err instanceof Error ? err : new Error('Network error');
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 1200));
              }
            }
          }

          if (lastErr || !data?.audioBase64) {
            throw lastErr || new Error(`No audio returned for part ${i + 1}.`);
          }

          finalModelUsed = (data.modelUsed as TtsModelId) || finalModelUsed;
          let chunkBlob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
          if (selectedVoice.isCloned && selectedVoice.acousticTarget?.eqMatch) {
            chunkBlob = await applyVoiceEqMatch(chunkBlob, selectedVoice.acousticTarget.eqMatch);
          }
          synthesizedParts.push({
            blob: chunkBlob,
            pauseAfterSec: chunk.pauseAfterSec,
          });
        }

        setGenerationProgress({
          currentChunk: chunks.length,
          totalChunks: chunks.length,
          percent: 98,
          stage: 'Stitching lossless WAV master...',
        });

        const stitched = await stitchWavBlobs(synthesizedParts);
        finalBlob = stitched.blob;
        finalDurationSec = stitched.durationSec;
        finalSampleRate = stitched.sampleRate;
        finalSizeBytes = stitched.sizeBytes;
      } else {
        // Standard single fast request
        const payload =
          mode === 'single'
            ? {
                mode: 'single',
                text: scriptText,
                baseVoice: selectedVoice.baseVoice,
                personaStyle: selectedVoice.stylePrompt,
                emotionPrompt: emotionPreset.directionPrompt,
                intensity,
                pace,
                language,
                styleNotes,
                model,
              }
            : {
                mode: 'dialogue',
                intensity,
                pace,
                language,
                styleNotes,
                model: 'gemini-3.8-flash-tts',
                turns: dialogueTurns
                  .filter((t) => t.text.trim().length > 0)
                  .map((t) => {
                    const v = allVoices.find((x) => x.id === t.voiceId) || allVoices[0];
                    const em = EMOTION_PRESETS.find((x) => x.id === t.emotion) || EMOTION_PRESETS[0];
                    return {
                      speakerName: t.speakerName || v.name,
                      baseVoice: v.baseVoice,
                      personaStyle: v.stylePrompt,
                      emotionPrompt: em.directionPrompt,
                      text: t.text,
                    };
                  }),
              };

        const res = await fetch('/api/tts/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Voice generation failed. Please try again.');
        }

        finalBlob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
        if (mode === 'single' && selectedVoice.isCloned && selectedVoice.acousticTarget?.eqMatch) {
          finalBlob = await applyVoiceEqMatch(finalBlob, selectedVoice.acousticTarget.eqMatch);
        }
        finalDurationSec = data.durationSec || 0;
        finalSampleRate = data.sampleRate || 24000;
        finalSizeBytes = finalBlob.size;
        finalModelUsed = data.modelUsed || model;
      }

      const takeTitle =
        title.trim() ||
        (mode === 'dialogue' ? 'Dialogue Take' : `${selectedVoice.name} · ${emotionPreset.label}`);

      const takeRecord: GeneratedTake = {
        id: `take_${Date.now()}`,
        title: takeTitle,
        mode,
        text:
          mode === 'single'
            ? scriptText.trim()
            : dialogueTurns.map((t) => `${t.speakerName}: ${t.text}`).join(' | '),
        language,
        voiceId: selectedVoice.id,
        voiceName: mode === 'dialogue' ? 'Multi-Speaker' : selectedVoice.name,
        emotion: selectedEmotion,
        emotionLabel: mode === 'dialogue' ? 'Dialogue' : emotionPreset.label,
        intensity,
        pace,
        styleNotes,
        model: finalModelUsed,
        durationSec: finalDurationSec,
        sampleRate: finalSampleRate,
        sizeBytes: finalSizeBytes,
        createdAt: Date.now(),
        dialogueTurns: mode === 'dialogue' ? dialogueTurns : undefined,
        hasAudioBlob: true,
      };

      try {
        await saveGeneratedTake(takeRecord, finalBlob);
      } catch (storageErr) {
        console.warn('[Storage save warning for large audio]', storageErr);
        flashNotice('Audio generated! File is too large for browser history storage — please export it now.');
      }
      setTakes((prev) => [takeRecord, ...prev]);

      setActiveTrack({
        id: takeRecord.id,
        title: takeRecord.title,
        subtitle: `${takeRecord.voiceName} · ${takeRecord.emotionLabel}`,
        blob: finalBlob,
        durationSec: takeRecord.durationSec,
        sizeBytes: takeRecord.sizeBytes,
        autoPlay: true,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate voice-over.');
    } finally {
      setIsGenerating(false);
      setGenerationProgress(null);
      cancelGenerateRef.current = false;
    }
  };

  const handlePreviewVoice = async (voice: VoiceProfile, lang: 'hi' | 'pa' | 'en') => {
    const cacheKey = `${voice.id}:${lang}`;
    const langTitle = lang === 'hi' ? 'Hindi' : lang === 'pa' ? 'Punjabi' : 'English';
    const cached = previewCacheRef.current.get(cacheKey);
    if (cached) {
      setActiveTrack({
        id: `preview-${cacheKey}`,
        title: `${voice.name} · ${langTitle} Preview`,
        subtitle: voice.subtitle,
        blob: cached.blob,
        durationSec: cached.durationSec,
        sizeBytes: cached.sizeBytes,
        autoPlay: true,
      });
      return;
    }

    setPreviewingVoiceId(voice.id);
    setErrorMsg(null);
    try {
      const sampleText =
        lang === 'hi'
          ? voice.defaultSampleTextHi
          : lang === 'pa'
            ? voice.defaultSampleTextPa ||
              'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੀ! ਅੱਜ ਅਸੀਂ ਪੂਰੀਆਂ ਭਾਵਨਾਵਾਂ ਤੇ ਕੁਦਰਤੀ ਆਵਾਜ਼ ਨਾਲ ਤੁਹਾਡੀ ਕਹਾਣੀ ਸੁਣਾ ਰਹੇ ਹਾਂ।'
            : voice.defaultSampleTextEn;
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'single',
          text: sampleText,
          baseVoice: voice.baseVoice,
          personaStyle: voice.stylePrompt,
          emotionPrompt: 'Warm, expressive, natural studio audition delivery.',
          intensity: 'expressive',
          pace: 'natural',
          language: lang === 'hi' ? 'hi-IN' : lang === 'pa' ? 'pa-IN' : 'en-US',
          model: 'gemini-3.8-flash-tts',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice preview failed.');
      let blob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
      if (voice.isCloned && voice.acousticTarget?.eqMatch) {
        blob = await applyVoiceEqMatch(blob, voice.acousticTarget.eqMatch);
      }
      previewCacheRef.current.set(cacheKey, {
        blob,
        durationSec: data.durationSec || 0,
        sizeBytes: blob.size,
      });
      setActiveTrack({
        id: `preview-${cacheKey}`,
        title: `${voice.name} · ${langTitle} Preview`,
        subtitle: voice.subtitle,
        blob,
        durationSec: data.durationSec,
        sizeBytes: blob.size,
        autoPlay: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to audition voice.';
      setErrorMsg(message);
      flashNotice(message);
    } finally {
      setPreviewingVoiceId(null);
    }
  };

  const handleDeleteVoice = async (voiceId: string) => {
    await deleteClonedVoice(voiceId);
    setClonedVoices((prev) => prev.filter((v) => v.id !== voiceId));
    if (selectedVoiceId === voiceId) {
      setSelectedVoiceId(BUILTIN_VOICES[0].id);
    }
    flashNotice('Cloned voice removed.');
  };

  const handlePlayTake = async (take: GeneratedTake) => {
    const blob = await getTakeAudioBlob(take.id);
    if (!blob) {
      flashNotice('Audio file is no longer available in local storage.');
      return;
    }
    setActiveTrack({
      id: take.id,
      title: take.title,
      subtitle: `${take.voiceName} · ${take.emotionLabel}`,
      blob,
      durationSec: take.durationSec,
      sizeBytes: take.sizeBytes,
      autoPlay: true,
    });
  };

  const handleExportTake = async (take: GeneratedTake) => {
    const blob = await getTakeAudioBlob(take.id);
    if (!blob) {
      flashNotice('Audio file is no longer available in local storage.');
      return;
    }
    setExportTrack({
      id: take.id,
      title: take.title,
      subtitle: `${take.voiceName} · ${take.emotionLabel}`,
      blob,
      durationSec: take.durationSec,
      sizeBytes: take.sizeBytes,
    });
  };

  const handleRestoreTake = (take: GeneratedTake) => {
    setTitle(take.title);
    setMode(take.mode);
    if (take.mode === 'dialogue' && take.dialogueTurns) {
      setDialogueTurns(take.dialogueTurns);
    } else {
      setScriptText(take.text);
      if (allVoices.some((v) => v.id === take.voiceId)) {
        setSelectedVoiceId(take.voiceId);
      }
      setSelectedEmotion(take.emotion);
    }
    setLanguage(take.language);
    setIntensity(take.intensity);
    setPace(take.pace);
    setStyleNotes(take.styleNotes || '');
    setModel(take.model);
    setActiveView('studio');
    flashNotice('Loaded script and emotion settings into Speech Studio.');
  };

  const handleDeleteTake = async (takeId: string) => {
    await deleteGeneratedTake(takeId);
    setTakes((prev) => prev.filter((t) => t.id !== takeId));
    if (activeTrack?.id === takeId) {
      setActiveTrack(null);
    }
  };

  const viewLabels: Record<StudioView, string> = {
    studio: 'Speech Studio',
    clone: 'Voice Clone Lab',
    library: 'Voice Library',
    history: 'Takes & Exports',
  };

  return (
    <div className="flex h-full overflow-hidden bg-[#F4F6F9] text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[240px] shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="flex h-16 items-center px-6 border-b border-slate-100">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Vaani Studio
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary studio navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
                {item.id === 'clone' && activeCloneJobsCount > 0 && (
                  <Loader2 className={`ml-auto h-3.5 w-3.5 animate-spin ${active ? 'text-white' : 'text-[#1D4ED8]'}`} />
                )}
                {item.id === 'clone' && activeCloneJobsCount === 0 && readyCloneJobsCount > 0 && (
                  <Check className={`ml-auto h-3.5 w-3.5 ${active ? 'text-emerald-300' : 'text-emerald-600'}`} />
                )}
                {item.id === 'library' && clonedVoices.length > 0 && (
                  <span
                    className={`ml-auto font-mono text-[11px] tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {allVoices.length}
                  </span>
                )}
                {item.id === 'history' && takes.length > 0 && (
                  <span
                    className={`ml-auto font-mono text-[11px] tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {takes.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Live Background Clone Indicator in Sidebar (only when jobs are running/ready) */}
        {(activeCloneJobsCount > 0 || readyCloneJobsCount > 0) && (
          <div className="mx-3 mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <button
              type="button"
              onClick={() => setActiveView('clone')}
              className="w-full text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                {activeCloneJobsCount > 0 ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" />
                    <span>Cloning {activeCloneJobsCount} voice{activeCloneJobsCount > 1 ? 's' : ''}</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>{readyCloneJobsCount} clone ready</span>
                  </>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                {activeCloneJobsCount > 0 ? 'Running in background · Click to view' : 'Click to review & save profile'}
              </p>
            </button>
          </div>
        )}

        <div className="border-t border-slate-100 p-4 text-[11px] text-slate-500">
          <p className="font-medium text-slate-700">Hindi, Punjabi &amp; English</p>
          <p className="mt-1 leading-relaxed">
            26 everyday emotions · WAV 48 kHz / 24-bit &amp; MP3 320 kbps export.
          </p>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/40 md:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="flex h-full w-64 flex-col bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
              <span className="font-display text-lg font-bold tracking-tight text-slate-900">
                Vaani Studio
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 md:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-slate-400 sm:inline whitespace-nowrap">Vaani Studio</span>
              <span className="hidden text-slate-300 sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-semibold text-slate-900 whitespace-nowrap">
                {viewLabels[activeView]}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeTrack && (
              <button
                type="button"
                onClick={() => setExportTrack(activeTrack)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Export Latest
              </button>
            )}
            {activeView !== 'clone' && (
              <button
                type="button"
                onClick={() => setActiveView('clone')}
                className="flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {activeCloneJobsCount > 0 && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {activeCloneJobsCount > 0 ? `Cloning (${activeCloneJobsCount})` : 'Clone Voice'}
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto px-4 py-6 md:px-6">
          {notice && (
            <div className="mx-auto mb-4 flex max-w-[1380px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-800 shadow-sm">
              <span>{notice.text}</span>
              <div className="flex items-center gap-2">
                {notice.actionLabel && notice.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      notice.onAction?.();
                      setNotice(null);
                    }}
                    className="font-semibold text-[#1D4ED8] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {notice.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="Dismiss notification"
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeView === 'studio' && (
            <SpeechStudioView
              allVoices={allVoices}
              mode={mode}
              setMode={setMode}
              scriptText={scriptText}
              setScriptText={setScriptText}
              title={title}
              setTitle={setTitle}
              selectedVoiceId={selectedVoiceId}
              setSelectedVoiceId={setSelectedVoiceId}
              selectedEmotion={selectedEmotion}
              setSelectedEmotion={setSelectedEmotion}
              intensity={intensity}
              setIntensity={setIntensity}
              language={language}
              setLanguage={setLanguage}
              pace={pace}
              setPace={setPace}
              styleNotes={styleNotes}
              setStyleNotes={setStyleNotes}
              model={model}
              setModel={setModel}
              dialogueTurns={dialogueTurns}
              setDialogueTurns={setDialogueTurns}
              isGenerating={isGenerating}
              generationProgress={generationProgress}
              onCancelGenerate={handleCancelGenerate}
              onGenerate={handleGenerate}
              onPreviewVoice={handlePreviewVoice}
              previewingVoiceId={previewingVoiceId}
              onOpenCloneLab={() => setActiveView('clone')}
              errorMsg={errorMsg}
              clearError={() => setErrorMsg(null)}
            />
          )}

          {activeView === 'clone' && (
            <VoiceCloneLabView
              jobs={cloneJobs}
              selectedJobId={selectedCloneJobId}
              onSelectJob={setSelectedCloneJobId}
              onStartCloneJob={startCloneJob}
              onMarkJobSaved={handleMarkJobSaved}
              onDismissJob={handleDismissJob}
              onPlayTrack={(track) => setActiveTrack(track)}
              onGoToStudio={() => setActiveView('studio')}
            />
          )}

          {activeView === 'library' && (
            <VoiceLibraryView
              voices={allVoices}
              activeVoiceId={selectedVoiceId}
              onUseVoice={(id) => {
                setSelectedVoiceId(id);
                setActiveView('studio');
              }}
              onPreviewVoice={handlePreviewVoice}
              previewingVoiceId={previewingVoiceId}
              onDeleteVoice={handleDeleteVoice}
              onOpenCloneLab={() => setActiveView('clone')}
            />
          )}

          {activeView === 'history' && (
            <HistoryExportsView
              takes={takes}
              activeTrackId={activeTrack?.id}
              onPlayTake={handlePlayTake}
              onExportTake={handleExportTake}
              onRestoreTake={handleRestoreTake}
              onDeleteTake={handleDeleteTake}
              onGoToStudio={() => setActiveView('studio')}
            />
          )}
        </main>

        {/* Pinned Audio Waveform Player */}
        <WaveformPlayer
          track={activeTrack}
          onExport={(track) => setExportTrack(track)}
          onClose={() => setActiveTrack(null)}
        />
      </div>

      {/* High-Quality Mastering & Export Modal */}
      <ExportModal track={exportTrack} onClose={() => setExportTrack(null)} />
    </div>
  );
}
