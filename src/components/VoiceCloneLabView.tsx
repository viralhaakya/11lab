import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Loader2,
  Mic,
  Play,
  Square,
  Trash2,
  Upload,
  Volume2,
  Wand2,
} from 'lucide-react';
import { CLONE_SAMPLE_SCRIPTS } from '../data/presets';
import {
  applyVoiceEqMatch,
  base64ToBlob,
  extractWaveformPeaks,
  formatBytes,
  formatTimecode,
} from '../lib/audioExport';
import { saveClonedVoice } from '../lib/studioDb';
import { BaseGeminiVoice, CloneJob, VoiceProfile } from '../types';
import { ActiveAudioTrack } from './WaveformPlayer';

function ageToGroup(age: number): VoiceProfile['ageGroup'] {
  if (age <= 12) return 'Child';
  if (age <= 19) return 'Teen';
  if (age <= 27) return 'Young Adult';
  if (age <= 44) return 'Adult';
  if (age <= 59) return 'Mature';
  if (age <= 71) return 'Senior';
  return 'Elder';
}

export interface StartCloneJobParams {
  sampleBlob: Blob;
  sampleName: string;
  sampleDurationSec: number;
  samplePeaks: number[];
  autoSaveEnabled: boolean;
  autoSaveName: string;
  consentGiven: boolean;
}

interface VoiceCloneLabViewProps {
  jobs: CloneJob[];
  selectedJobId: string | null;
  onSelectJob: (jobId: string | null) => void;
  onStartCloneJob: (params: StartCloneJobParams) => string;
  onMarkJobSaved: (jobId: string, voice: VoiceProfile) => void;
  onDismissJob: (jobId: string) => void;
  onPlayTrack: (track: ActiveAudioTrack) => void;
  onGoToStudio: () => void;
}

const BASE_VOICE_INFO: Array<{ id: BaseGeminiVoice; label: string; desc: string }> = [
  { id: 'Kore', label: 'Kore', desc: 'Warm, clear female alto' },
  { id: 'Zephyr', label: 'Zephyr', desc: 'Bright, light youthful voice' },
  { id: 'Puck', label: 'Puck', desc: 'Expressive mid-range male' },
  { id: 'Charon', label: 'Charon', desc: 'Deep, calm documentary male' },
  { id: 'Fenrir', label: 'Fenrir', desc: 'Bold, textured dramatic baritone' },
];

export function VoiceCloneLabView({
  jobs,
  selectedJobId,
  onSelectJob,
  onStartCloneJob,
  onMarkJobSaved,
  onDismissJob,
  onPlayTrack,
  onGoToStudio,
}: VoiceCloneLabViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const animRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const meterCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [inputMode, setInputMode] = useState<'record' | 'upload'>('record');
  const [promptLang, setPromptLang] = useState<'hi' | 'pa' | 'en' | 'hinglish'>('hi');
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);

  // Current staged sample (ready to send to background clone queue)
  const [sampleBlob, setSampleBlob] = useState<Blob | null>(null);
  const [sampleName, setSampleName] = useState<string>('');
  const [sampleDuration, setSampleDuration] = useState(0);
  const [samplePeaks, setSamplePeaks] = useState<number[]>([]);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(true);
  const [autoSaveName, setAutoSaveName] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);

  // Elapsed timer tick for active jobs
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasRunningJobs = jobs.some((j) => j.status === 'preparing' || j.status === 'analyzing');

  useEffect(() => {
    if (!hasRunningJobs) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [hasRunningJobs]);

  // Active job being reviewed on the right workbench
  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobs[0] || null;

  // Editable fields synced to selected completed job
  const [voiceName, setVoiceName] = useState('');
  const [baseVoice, setBaseVoice] = useState<BaseGeminiVoice>('Kore');
  const [estimatedAge, setEstimatedAge] = useState<number>(30);
  const [stylePrompt, setStylePrompt] = useState('');
  const [description, setDescription] = useState('');
  const [accent, setAccent] = useState('');
  const [register, setRegister] = useState('');
  const [timbre, setTimbre] = useState('');
  const [cadence, setCadence] = useState('');
  const [primaryLangs, setPrimaryLangs] = useState<Array<'Hindi' | 'Punjabi' | 'English' | 'Hinglish'>>(['Hindi', 'English']);
  const [reviewConsent, setReviewConsent] = useState(false);

  const [isPreviewingClone, setIsPreviewingClone] = useState(false);
  const [clonePreviewText, setClonePreviewText] = useState(
    'नमस्ते! This is a preview of my cloned voice profile speaking Hindi and English with natural emotion.'
  );
  const [clonePreviewReadyForJobId, setClonePreviewReadyForJobId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedJob?.analysis) return;
    const a = selectedJob.analysis;
    setVoiceName(selectedJob.autoSaveName || a.suggestedName || 'My Cloned Voice');
    setBaseVoice(a.recommendedBaseVoice || 'Kore');
    setEstimatedAge(
      typeof a.estimatedAge === 'number' && Number.isFinite(a.estimatedAge)
        ? Math.max(10, Math.min(80, Math.round(a.estimatedAge)))
        : 30
    );
    setStylePrompt(a.stylePrompt || '');
    setDescription(a.description || '');
    setAccent(a.accent || 'Natural Indian');
    setRegister(a.register || 'Balanced Mid');
    setTimbre(a.timbre || 'Clear, warm studio tone');
    setCadence(a.cadence || 'Natural conversational pacing');
    setPrimaryLangs(
      Array.isArray(a.primaryLanguages) && a.primaryLanguages.length > 0
        ? a.primaryLanguages
        : ['Hindi', 'English']
    );
    setReviewConsent(selectedJob.consentGiven);
    if (a.transcript && a.transcript.trim().length > 10) {
      setClonePreviewText(a.transcript.trim());
    }
  }, [selectedJob?.id, selectedJob?.analysis]);

  // Cleanup recording resources on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
    };
  }, []);

  const ingestSample = async (blob: Blob, label: string) => {
    setErrorMsg(null);
    setSampleBlob(blob);
    setSampleName(label);
    const { peaks, durationSec } = await extractWaveformPeaks(blob, 72);
    setSamplePeaks(peaks);
    setSampleDuration(durationSec);
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(wav|mp3|m4a|ogg|webm|aac|flac)$/i.test(file.name)) {
      setErrorMsg('Please upload a valid audio file (.wav, .mp3, .m4a, .webm, or .ogg).');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('Audio sample must be under 15 MB (best: 10–30 seconds of clean speech).');
      return;
    }
    ingestSample(file, file.name);
  };

  const drawLiveMeter = () => {
    const canvas = meterCanvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      animRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);

      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const bars = 40;
      const gap = 3;
      const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
      const midY = h / 2;

      for (let i = 0; i < bars; i++) {
        const val = dataArray[Math.floor((i / bars) * (bufferLength * 0.65))] || 0;
        const norm = Math.max(0.08, val / 255);
        const bh = norm * (h - 6);
        ctx.fillStyle = norm > 0.25 ? '#1D4ED8' : '#94A3B8';
        ctx.beginPath();
        ctx.roundRect(i * (barW + gap), midY - bh / 2, barW, bh, 2);
        ctx.fill();
      }
    };
    render();
  };

  const startRecording = async () => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyserRef.current = analyser;

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        ingestSample(blob, `mic_recording_${new Date().toLocaleTimeString().replace(/[:\s]/g, '_')}.webm`);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (audioCtxRef.current) {
          audioCtxRef.current.close().catch(() => {});
          audioCtxRef.current = null;
        }
        if (animRef.current) {
          cancelAnimationFrame(animRef.current);
          animRef.current = null;
        }
      };

      recorder.start(120);
      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
      requestAnimationFrame(drawLiveMeter);
    } catch {
      setErrorMsg('Microphone access was denied. Please allow microphone permission or upload an audio file instead.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleQueueCloneJob = () => {
    if (!sampleBlob) return;
    setErrorMsg(null);
    const jobId = onStartCloneJob({
      sampleBlob,
      sampleName,
      sampleDurationSec: sampleDuration,
      samplePeaks,
      autoSaveEnabled: autoSaveEnabled && consentChecked,
      autoSaveName: autoSaveName.trim(),
      consentGiven: consentChecked,
    });
    onSelectJob(jobId);
    // Clear staged sample so user can queue another sample immediately if desired
    setSampleBlob(null);
    setSampleName('');
    setSampleDuration(0);
    setSamplePeaks([]);
    setAutoSaveName('');
  };

  const handlePreviewClone = async () => {
    if (!clonePreviewText.trim() || !selectedJob) return;
    setIsPreviewingClone(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/tts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'single',
          text: clonePreviewText,
          baseVoice,
          personaStyle: stylePrompt,
          emotionPrompt: 'Deliver naturally matching the described voice persona.',
          intensity: 'balanced',
          pace: 'natural',
          language: 'auto',
          model: 'gemini-3.8-flash-tts',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate preview.');
      const rawBlob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
      const matchedBlob = await applyVoiceEqMatch(
        rawBlob,
        selectedJob.analysis?.acousticFeatures?.eqMatch
      );
      setClonePreviewReadyForJobId(selectedJob.id);
      onPlayTrack({
        id: `clone-preview-${Date.now()}`,
        title: `${voiceName || 'Cloned Voice'} · Preview`,
        subtitle: `EQ & persona matched (${baseVoice})`,
        blob: matchedBlob,
        durationSec: data.durationSec,
        sizeBytes: matchedBlob.size,
        autoPlay: true,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Preview synthesis failed.');
    } finally {
      setIsPreviewingClone(false);
    }
  };

  const handleSaveVoice = async () => {
    if (!selectedJob?.analysis || !voiceName.trim() || !reviewConsent) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const cleanName = voiceName.trim();
      const initials = cleanName
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase();

      const clampedAge = Math.max(10, Math.min(80, Math.round(estimatedAge || 30)));
      const derivedAgeGroup =
        selectedJob.analysis.ageGroup && selectedJob.analysis.estimatedAge === clampedAge
          ? selectedJob.analysis.ageGroup
          : ageToGroup(clampedAge);

      const profile: VoiceProfile = {
        id: `clone_${Date.now()}`,
        name: cleanName,
        subtitle: `${register} · Cloned`,
        languageLabel: primaryLangs.join(' · '),
        primaryLanguages: primaryLangs,
        gender: selectedJob.analysis.gender,
        age: clampedAge,
        ageGroup: derivedAgeGroup,
        baseVoice,
        accent,
        register,
        timbre,
        cadence,
        stylePrompt: stylePrompt.trim(),
        description: description.trim() || `Custom cloned voice profile modeled from ${selectedJob.sampleName}.`,
        bestFor: selectedJob.analysis.bestFor || 'Hindi & English voice-overs',
        defaultSampleTextHi: 'नमस्ते! यह मेरी क्लोन की गई आवाज़ का नया सैंपल है — हिंदी और इंग्लिश दोनों में पूरी भावनाओं के साथ।',
        defaultSampleTextPa: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ! ਇਹ ਮੇਰੀ ਕਲੋਨ ਕੀਤੀ ਆਵਾਜ਼ ਦਾ ਨਵਾਂ ਸੈਂਪਲ ਹੈ — ਪੰਜਾਬੀ ਵਿੱਚ ਪੂਰੀਆਂ ਭਾਵਨਾਵਾਂ ਦੇ ਨਾਲ।',
        defaultSampleTextEn: 'Hello! This is my newly created voice profile ready for expressive narration in both Hindi and English.',
        initials: initials || 'CV',
        isCloned: true,
        createdAt: Date.now(),
        sampleTranscript: selectedJob.analysis.transcript,
        sampleDurationSec: selectedJob.sampleDurationSec,
        sampleMimeType: selectedJob.sampleBlob.type,
        waveformPeaks: selectedJob.samplePeaks,
        hasReferenceSample: true,
        acousticTarget: selectedJob.analysis.acousticFeatures,
      };

      await saveClonedVoice(profile, selectedJob.sampleBlob);
      onMarkJobSaved(selectedJob.id, profile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save cloned voice locally.');
    } finally {
      setIsSaving(false);
    }
  };

  const getElapsedSec = (job: CloneJob) => {
    const end = job.finishedAt || nowMs;
    return Math.max(0, Math.round((end - job.startedAt) / 1000));
  };

  return (
    <div className="mx-auto max-w-[1240px] space-y-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Voice Cloning Lab
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Fast acoustic cloning with silence trimming, pitch measurement &amp; parallel profiling — runs in the background while you keep creating.
          </p>
        </div>
        <p className="text-xs text-slate-400">
          Saved privately in your browser
        </p>
      </div>

      {/* Background Jobs Queue Strip */}
      {jobs.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-xs font-semibold text-slate-900">
              Background Cloning Queue ({jobs.length})
            </h2>
            {hasRunningJobs && (
              <button
                type="button"
                onClick={onGoToStudio}
                className="flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Continue in Speech Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
            {jobs.map((job) => {
              const isSelected = selectedJob?.id === job.id;
              const isActive = job.status === 'preparing' || job.status === 'analyzing';
              return (
                <div
                  key={job.id}
                  onClick={() => onSelectJob(job.id)}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition ${
                    isSelected
                      ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.04]'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {isActive ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#1D4ED8]" />
                    ) : job.status === 'error' ? (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
                    ) : (
                      <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {job.autoSaveName || job.analysis?.suggestedName || job.sampleName}
                      </p>
                      <p className="truncate text-[11px] text-slate-500 font-mono tabular-nums">
                        {job.stageLabel} · {getElapsedSec(job)}s
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismissJob(job.id);
                    }}
                    aria-label="Dismiss cloning job"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Step 1: Capture Sample */}
        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">01. Capture Reference Sample</h2>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setInputMode('record')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  inputMode === 'record' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Record Mic
              </button>
              <button
                type="button"
                onClick={() => setInputMode('upload')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  inputMode === 'upload' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upload Audio
              </button>
            </div>
          </div>

          {inputMode === 'record' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500">Suggested reading script</span>
                  <div className="flex gap-1">
                    {(['hi', 'pa', 'hinglish', 'en'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => setPromptLang(l)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                          promptLang === l
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:bg-slate-200/70'
                        }`}
                      >
                        {l === 'hi' ? 'Hindi' : l === 'pa' ? 'Punjabi' : l === 'hinglish' ? 'Hinglish' : 'English'}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-800">
                  {CLONE_SAMPLE_SCRIPTS[promptLang]}
                </p>
              </div>

              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white px-5 py-6">
                <canvas
                  ref={meterCanvasRef}
                  className={`h-12 w-full max-w-sm ${isRecording ? 'opacity-100' : 'opacity-25'}`}
                />
                <div className="mt-3 font-mono text-lg font-medium text-slate-900 tabular-nums">
                  {formatTimecode(recordSeconds)}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {isRecording
                    ? 'Recording clearly... 10–25 seconds gives the best accuracy'
                    : 'Auto-trims silence & measures pitch for fast profiling'}
                </p>
                <button
                  type="button"
                  onClick={isRecording ? stopRecording : startRecording}
                  className={`mt-4 flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition cursor-pointer ${
                    isRecording
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {isRecording ? (
                    <>
                      <Square className="h-3.5 w-3.5 fill-current" />
                      Stop Recording
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      Start Recording
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                handleFileChange(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition ${
                isDragOver
                  ? 'border-[#1D4ED8] bg-[#1D4ED8]/[0.04]'
                  : 'border-slate-300 bg-slate-50/50 hover:border-slate-400 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-700">
                <Upload className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Drop an audio sample or click to browse
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Supports WAV, MP3, M4A, WEBM, or OGG · Auto-trimmed to cleanest 25s mono WAV
              </p>
            </div>
          )}

          {/* Staged Sample Ready to Queue */}
          {sampleBlob && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">{sampleName}</p>
                  <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {formatTimecode(sampleDuration)} · {formatBytes(sampleBlob.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onPlayTrack({
                      id: `sample-${sampleName}`,
                      title: 'Original Reference Sample',
                      subtitle: sampleName,
                      blob: sampleBlob,
                      durationSec: sampleDuration,
                      sizeBytes: sampleBlob.size,
                      autoPlay: true,
                    })
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  Play
                </button>
              </div>

              {samplePeaks.length > 0 && (
                <div className="flex h-8 items-center gap-[2px]">
                  {samplePeaks.map((p, idx) => (
                    <span
                      key={idx}
                      className="flex-1 rounded-full bg-[#1D4ED8]/60"
                      style={{ height: `${Math.max(14, Math.round(p * 100))}%` }}
                    />
                  ))}
                </div>
              )}

              <div>
                <label htmlFor="autosave-name" className="text-xs font-medium text-slate-700">
                  Voice Name <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <input
                  id="autosave-name"
                  type="text"
                  value={autoSaveName}
                  onChange={(e) => setAutoSaveName(e.target.value)}
                  placeholder="e.g., My Hindi Narrator"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div className="space-y-2 text-xs text-slate-600">
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-[#1D4ED8]"
                  />
                  <span>I own this voice or have permission to clone it.</span>
                </label>
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    checked={autoSaveEnabled}
                    disabled={!consentChecked}
                    onChange={(e) => setAutoSaveEnabled(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-[#1D4ED8] disabled:opacity-40"
                  />
                  <span className={!consentChecked ? 'opacity-50' : ''}>
                    Auto-save to library as soon as background cloning finishes
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={handleQueueCloneJob}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1E40AF] cursor-pointer"
              >
                <Wand2 className="h-4 w-4" />
                Start Fast Background Cloning
              </button>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {errorMsg}
            </p>
          )}
        </section>

        {/* Step 2: Acoustic Persona Workbench */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <h2 className="text-sm font-semibold text-slate-900">02. Voice Persona Profile</h2>
          <p className="mt-1 text-xs text-slate-500">
            Matches measured pitch (F0 Hz), 3-band EQ tonal balance, age, accent, timbre, and cadence to get as close as possible to your sample.
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Note: Acoustic persona and EQ matching steers studio base voices rather than raw zero-shot speaker embeddings, so results closely mirror the speaker&apos;s character rather than producing an identical copy.
          </p>

          {!selectedJob ? (
            <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-slate-100 bg-slate-50/70 px-6 py-16 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-200/70 text-slate-500">
                <Volume2 className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-800">
                Waiting for a cloning job
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Record or upload a sample on the left and start cloning. It runs in the background so you can freely switch to Speech Studio anytime.
              </p>
            </div>
          ) : selectedJob.status === 'preparing' || selectedJob.status === 'analyzing' ? (
            <div className="mt-6 flex flex-col items-center justify-center rounded-xl border border-[#1D4ED8]/20 bg-[#1D4ED8]/[0.03] px-6 py-14 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[#1D4ED8]" />
              <p className="mt-3 text-sm font-semibold text-slate-900">
                {selectedJob.stageLabel}
              </p>
              <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
                {selectedJob.sampleName} · Elapsed {getElapsedSec(selectedJob)}s
              </p>
              <button
                type="button"
                onClick={onGoToStudio}
                className="mt-5 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 cursor-pointer"
              >
                Keep Working in Speech Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : selectedJob.status === 'error' ? (
            <div className="mt-6 rounded-xl border border-red-200 bg-red-50 p-5 text-xs text-red-700">
              <p className="font-semibold">Cloning failed for {selectedJob.sampleName}</p>
              <p className="mt-1">{selectedJob.errorMsg || 'Please try another clean audio sample.'}</p>
            </div>
          ) : selectedJob.analysis ? (
            <div className="mt-5 space-y-4">
              {selectedJob.status === 'saved' && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Check className="h-4 w-4 shrink-0" />
                    Saved to Voice Library automatically
                  </span>
                  <button
                    type="button"
                    onClick={onGoToStudio}
                    className="font-semibold underline whitespace-nowrap cursor-pointer"
                  >
                    Use in Studio
                  </button>
                </div>
              )}

              {/* Detected Traits + Measured Acoustics */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4 text-xs">
                <div>
                  <span className="text-slate-400">Register</span>
                  <p className="mt-0.5 font-medium text-slate-900">{register}</p>
                </div>
                <div>
                  <span className="text-slate-400">Accent</span>
                  <p className="mt-0.5 font-medium text-slate-900">{accent}</p>
                </div>
                <div>
                  <span className="text-slate-400">Timbre</span>
                  <p className="mt-0.5 font-medium text-slate-900">{timbre}</p>
                </div>
                <div>
                  <span className="text-slate-400">Cadence</span>
                  <p className="mt-0.5 font-medium text-slate-900">{cadence}</p>
                </div>
                {selectedJob.analysis.acousticFeatures && (
                  <>
                    <div>
                      <span className="text-slate-400">Measured Pitch (F0)</span>
                      <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                        {selectedJob.analysis.acousticFeatures.medianPitchHz
                          ? `${selectedJob.analysis.acousticFeatures.medianPitchHz} Hz · ${selectedJob.analysis.acousticFeatures.pitchVariation}`
                          : 'Auto-detected'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Signal Tone</span>
                      <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                        {selectedJob.analysis.acousticFeatures.brightnessLabel} · {Math.round(selectedJob.analysis.acousticFeatures.activeSpeechRatio * 100)}% speech
                      </p>
                    </div>
                    {selectedJob.analysis.acousticFeatures.eqMatch && (
                      <div className="col-span-2 border-t border-slate-200/70 pt-2.5">
                        <span className="text-slate-400">3-Band EQ Tone Match</span>
                        <p className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                          Low {selectedJob.analysis.acousticFeatures.eqMatch.lowDb >= 0 ? '+' : ''}
                          {selectedJob.analysis.acousticFeatures.eqMatch.lowDb.toFixed(1)} dB · Mid{' '}
                          {selectedJob.analysis.acousticFeatures.eqMatch.midDb >= 0 ? '+' : ''}
                          {selectedJob.analysis.acousticFeatures.eqMatch.midDb.toFixed(1)} dB · High{' '}
                          {selectedJob.analysis.acousticFeatures.eqMatch.highDb >= 0 ? '+' : ''}
                          {selectedJob.analysis.acousticFeatures.eqMatch.highDb.toFixed(1)} dB
                        </p>
                      </div>
                    )}
                  </>
                )}
              </div>

              {selectedJob.analysis.transcript && (
                <div>
                  <span className="text-xs font-medium text-slate-600">Transcribed Sample</span>
                  <p className="mt-1 rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                    &ldquo;{selectedJob.analysis.transcript}&rdquo;
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-5">
                  <label htmlFor="clone-name" className="text-xs font-medium text-slate-700">
                    Voice Name
                  </label>
                  <input
                    id="clone-name"
                    type="text"
                    value={voiceName}
                    onChange={(e) => setVoiceName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="clone-base" className="text-xs font-medium text-slate-700">
                    Matched Base Voice
                  </label>
                  <select
                    id="clone-base"
                    value={baseVoice}
                    onChange={(e) => setBaseVoice(e.target.value as BaseGeminiVoice)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-[#1D4ED8]"
                  >
                    {BASE_VOICE_INFO.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label} — {b.desc}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="clone-age" className="text-xs font-medium text-slate-700">
                    Age ({ageToGroup(estimatedAge)})
                  </label>
                  <input
                    id="clone-age"
                    type="number"
                    min={10}
                    max={80}
                    value={estimatedAge}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setEstimatedAge(Number.isFinite(val) ? val : 30);
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs font-medium text-slate-900 tabular-nums outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="clone-style" className="text-xs font-medium text-slate-700">
                  Acoustic Direction Profile
                </label>
                <textarea
                  id="clone-style"
                  value={stylePrompt}
                  onChange={(e) => setStylePrompt(e.target.value)}
                  rows={3}
                  className="mt-1 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-[#1D4ED8]"
                />
              </div>

              {/* A/B Audition */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                <label htmlFor="clone-preview-text" className="text-xs font-medium text-slate-700">
                  Test Cloned Voice (A/B Compare)
                </label>
                <textarea
                  id="clone-preview-text"
                  value={clonePreviewText}
                  onChange={(e) => setClonePreviewText(e.target.value)}
                  rows={2}
                  className="mt-1.5 w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 outline-none focus:border-[#1D4ED8]"
                />
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handlePreviewClone}
                    disabled={isPreviewingClone || !clonePreviewText.trim()}
                    className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    {isPreviewingClone ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    Synthesize Clone Preview
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onPlayTrack({
                        id: `sample-ab-${selectedJob.id}`,
                        title: 'Original Sample',
                        subtitle: selectedJob.sampleName,
                        blob: selectedJob.sampleBlob,
                        durationSec: selectedJob.sampleDurationSec,
                        sizeBytes: selectedJob.sampleBlob.size,
                        autoPlay: true,
                      })
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Play className="h-3 w-3" />
                    Play Original
                  </button>
                  {clonePreviewReadyForJobId === selectedJob.id && (
                    <span className="ml-auto self-center text-[11px] font-medium text-emerald-700 flex items-center gap-1">
                      <Check className="h-3.5 w-3.5" />
                      Preview ready
                    </span>
                  )}
                </div>
              </div>

              {selectedJob.status !== 'saved' && (
                <>
                  <label className="flex cursor-pointer items-start gap-2.5 pt-1 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={reviewConsent}
                      onChange={(e) => setReviewConsent(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#1D4ED8]"
                    />
                    <span>
                      I confirm this is my own voice or I have explicit permission from the speaker to create this voice profile.
                    </span>
                  </label>

                  <button
                    type="button"
                    onClick={handleSaveVoice}
                    disabled={isSaving || !voiceName.trim() || !reviewConsent}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving to Library...
                      </>
                    ) : (
                      'Save Cloned Voice to Library'
                    )}
                  </button>
                </>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
