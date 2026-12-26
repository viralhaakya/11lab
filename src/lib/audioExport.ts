import { Mp3Encoder } from '@breezystack/lamejs';
import { AcousticFeatures, ExportFormat, MasteringPreset } from '../types';

export function base64ToBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function formatTimecode(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const totalSec = Math.floor(sec);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[^\p{L}\p{N}\s\-_]/gu, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return cleaned || 'vaani_voiceover';
}

export async function decodeAudioBlob(blob: Blob): Promise<AudioBuffer> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function extractWaveformPeaks(blob: Blob, bars = 88): Promise<{ peaks: number[]; durationSec: number }> {
  try {
    const buffer = await decodeAudioBlob(blob);
    const channel = buffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channel.length / bars));
    const rawPeaks: number[] = [];
    let maxPeak = 0.001;
    for (let i = 0; i < bars; i++) {
      const start = i * blockSize;
      const end = Math.min(channel.length, start + blockSize);
      let sum = 0;
      let peak = 0;
      for (let j = start; j < end; j++) {
        const abs = Math.abs(channel[j]);
        if (abs > peak) peak = abs;
        sum += abs * abs;
      }
      const rms = Math.sqrt(sum / Math.max(1, end - start));
      const blended = peak * 0.55 + rms * 0.45;
      if (blended > maxPeak) maxPeak = blended;
      rawPeaks.push(blended);
    }
    const peaks = rawPeaks.map((v) => Math.max(0.08, Math.min(1, v / maxPeak)));
    return { peaks, durationSec: buffer.duration };
  } catch {
    return {
      peaks: Array.from({ length: bars }, (_, i) => 0.18 + Math.abs(Math.sin(i * 0.45)) * 0.5),
      durationSec: 0,
    };
  }
}

/**
 * Estimate median fundamental frequency (F0) via lightweight autocorrelation on voiced frames.
 */
function estimatePitchAndVariance(samples: Float32Array, sampleRate: number): {
  medianPitchHz: number | null;
  pitchVariation: AcousticFeatures['pitchVariation'];
} {
  const frameLen = Math.floor(sampleRate * 0.04); // 40ms
  const hop = Math.floor(sampleRate * 0.04); // 40ms step
  const minLag = Math.floor(sampleRate / 340); // ~340 Hz max
  const maxLag = Math.floor(sampleRate / 70);  // ~70 Hz min
  const pitches: number[] = [];

  for (let start = 0; start + frameLen < samples.length && pitches.length < 180; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameLen; i++) {
      const s = samples[start + i];
      energy += s * s;
    }
    const rms = Math.sqrt(energy / frameLen);
    if (rms < 0.025) continue; // skip silence / unvoiced weak frames

    let bestLag = -1;
    let bestCorr = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < frameLen - lag; i++) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        corr += a * b;
        normA += a * a;
        normB += b * b;
      }
      const denom = Math.sqrt(normA * normB);
      const val = denom > 0 ? corr / denom : 0;
      if (val > bestCorr) {
        bestCorr = val;
        bestLag = lag;
      }
    }

    if (bestLag > 0 && bestCorr > 0.48) {
      const hz = sampleRate / bestLag;
      if (hz >= 70 && hz <= 340) pitches.push(hz);
    }
  }

  if (pitches.length < 5) {
    return { medianPitchHz: null, pitchVariation: 'Unknown' };
  }

  pitches.sort((a, b) => a - b);
  const median = Math.round(pitches[Math.floor(pitches.length / 2)]);
  const q25 = pitches[Math.floor(pitches.length * 0.25)];
  const q75 = pitches[Math.floor(pitches.length * 0.75)];
  const iqrRatio = median > 0 ? (q75 - q25) / median : 0;

  let pitchVariation: AcousticFeatures['pitchVariation'] = 'Balanced';
  if (iqrRatio < 0.14) pitchVariation = 'Steady';
  else if (iqrRatio > 0.28) pitchVariation = 'Expressive';

  return { medianPitchHz: median, pitchVariation };
}

/**
 * Downsamples, trims dead silence, clips to max 25 seconds of active speech,
 * and measures real acoustic characteristics (F0 pitch, brightness, dynamic range).
 * Cuts upload size & Gemini multimodal voice-profiling latency dramatically while boosting accuracy.
 */
export async function prepareSampleForCloning(sourceBlob: Blob, maxSeconds = 25): Promise<{
  optimizedBlob: Blob;
  mimeType: string;
  features: AcousticFeatures;
}> {
  const decoded = await decodeAudioBlob(sourceBlob);
  const targetRate = 16000;
  const origDuration = decoded.duration;

  // Mix down to mono 16 kHz cleanly via OfflineAudioContext
  const totalOutFrames = Math.max(1, Math.min(Math.ceil(origDuration * targetRate), Math.ceil(60 * targetRate)));
  const offline = new OfflineAudioContext(1, totalOutFrames, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  const monoBuf = await offline.startRendering();
  const mono = monoBuf.getChannelData(0);

  // Measure frame RMS to trim leading/trailing silence and detect speech ratio
  const win = Math.floor(targetRate * 0.05); // 50ms
  let peak = 0;
  for (let i = 0; i < mono.length; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  const silenceThreshold = Math.max(0.008, peak * 0.045);

  let firstActive = 0;
  let lastActive = mono.length - 1;
  let activeFrames = 0;
  let totalFrames = 0;
  const rmsValues: number[] = [];

  for (let i = 0; i < mono.length; i += win) {
    const end = Math.min(mono.length, i + win);
    let sum = 0;
    for (let j = i; j < end; j++) sum += mono[j] * mono[j];
    const rms = Math.sqrt(sum / Math.max(1, end - i));
    totalFrames++;
    if (rms > silenceThreshold) {
      if (activeFrames === 0) firstActive = i;
      lastActive = end;
      activeFrames++;
      rmsValues.push(rms);
    }
  }

  const pad = Math.floor(targetRate * 0.15);
  const trimStart = Math.max(0, firstActive - pad);
  const maxFrames = Math.floor(maxSeconds * targetRate);
  const trimEnd = Math.min(mono.length, Math.min(lastActive + pad, trimStart + maxFrames));
  const sliceLen = Math.max(Math.floor(targetRate * 0.5), trimEnd - trimStart);
  const trimmed = mono.slice(trimStart, trimStart + sliceLen);

  // Normalize trimmed clip gently to -1.5 dBFS so quiet mics transcribe & analyze clearly
  let trimPeak = 0.001;
  for (let i = 0; i < trimmed.length; i++) {
    const a = Math.abs(trimmed[i]);
    if (a > trimPeak) trimPeak = a;
  }
  const gain = Math.min(6, 0.84 / trimPeak);
  for (let i = 0; i < trimmed.length; i++) {
    trimmed[i] = Math.max(-1, Math.min(1, trimmed[i] * gain));
  }

  // Zero-crossing rate proxy for spectral brightness (higher ZCR = crisper/brighter voice)
  let zcrCount = 0;
  for (let i = 1; i < trimmed.length; i++) {
    if ((trimmed[i] >= 0 && trimmed[i - 1] < 0) || (trimmed[i] < 0 && trimmed[i - 1] >= 0)) {
      zcrCount++;
    }
  }
  const zcrRatio = zcrCount / Math.max(1, trimmed.length);
  const brightnessLabel: AcousticFeatures['brightnessLabel'] =
    zcrRatio < 0.065 ? 'Warm / Deep' : zcrRatio > 0.12 ? 'Bright / Crisp' : 'Balanced';

  // Pitch & dynamic range
  const { medianPitchHz, pitchVariation } = estimatePitchAndVariance(trimmed, targetRate);
  let dynamicRangeDb = 12;
  if (rmsValues.length > 4) {
    rmsValues.sort((a, b) => a - b);
    const low = Math.max(0.001, rmsValues[Math.floor(rmsValues.length * 0.15)]);
    const high = Math.max(low, rmsValues[Math.floor(rmsValues.length * 0.9)]);
    dynamicRangeDb = Math.round(20 * Math.log10(high / low));
  }

  // Package trimmed 16 kHz mono WAV
  const outBuf = new AudioBuffer({ length: trimmed.length, numberOfChannels: 1, sampleRate: targetRate });
  outBuf.copyToChannel(trimmed, 0);
  const optimizedBlob = encodeWavBlob(outBuf, 16);

  // Measure real 3-band spectral energy (Low 80–400Hz, Mid 400–2kHz, High 2–6kHz) for EQ matching
  let eqMatch: AcousticFeatures['eqMatch'] = undefined;
  try {
    const measureBandRms = async (type: BiquadFilterType, freq: number, q = 0.7) => {
      const bandCtx = new OfflineAudioContext(1, trimmed.length, targetRate);
      const bSrc = bandCtx.createBufferSource();
      bSrc.buffer = outBuf;
      const filter = bandCtx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      bSrc.connect(filter);
      filter.connect(bandCtx.destination);
      bSrc.start(0);
      const buf = await bandCtx.startRendering();
      const d = buf.getChannelData(0);
      let s = 0;
      for (let i = 0; i < d.length; i += 2) s += d[i] * d[i];
      return Math.sqrt(s / Math.max(1, d.length / 2)) + 1e-6;
    };

    const [lowRms, midRms, highRms] = await Promise.all([
      measureBandRms('lowpass', 400),
      measureBandRms('bandpass', 1000, 0.8),
      measureBandRms('highpass', 2200),
    ]);
    const refMean = (lowRms + midRms + highRms) / 3;
    const clampDb = (db: number) => Math.max(-4.5, Math.min(4.5, Number(db.toFixed(1))));
    // Compare to typical balanced voice ratios (~0.42 low, ~0.38 mid, ~0.20 high)
    eqMatch = {
      lowDb: clampDb(20 * Math.log10((lowRms / refMean) / 1.25)),
      midDb: clampDb(20 * Math.log10((midRms / refMean) / 1.1)),
      highDb: clampDb(20 * Math.log10((highRms / refMean) / 0.65)),
    };
  } catch {
    eqMatch = undefined;
  }

  return {
    optimizedBlob,
    mimeType: 'audio/wav',
    features: {
      durationSec: Number(origDuration.toFixed(1)),
      trimmedDurationSec: Number((trimmed.length / targetRate).toFixed(1)),
      medianPitchHz,
      pitchVariation,
      brightnessLabel,
      activeSpeechRatio: totalFrames > 0 ? Number((activeFrames / totalFrames).toFixed(2)) : 1,
      dynamicRangeDb,
      eqMatch,
    },
  };
}

/**
 * Applies subtle 3-band EQ tone matching derived from the user's reference voice sample
 * so cloned synthesis better mirrors the warmth, body, and crispness of the original speaker.
 */
export async function applyVoiceEqMatch(
  sourceBlob: Blob,
  eqMatch?: { lowDb: number; midDb: number; highDb: number }
): Promise<Blob> {
  if (!eqMatch) return sourceBlob;
  if (
    Math.abs(eqMatch.lowDb) < 0.4 &&
    Math.abs(eqMatch.midDb) < 0.4 &&
    Math.abs(eqMatch.highDb) < 0.4
  ) {
    return sourceBlob;
  }
  try {
    const srcBuf = await decodeAudioBlob(sourceBlob);
    const offline = new OfflineAudioContext(1, srcBuf.length, srcBuf.sampleRate);
    const src = offline.createBufferSource();
    src.buffer = srcBuf;

    const low = offline.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 280;
    low.gain.value = eqMatch.lowDb * 0.65; // gentle natural blend

    const mid = offline.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 1100;
    mid.Q.value = 0.8;
    mid.gain.value = eqMatch.midDb * 0.55;

    const high = offline.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 2800;
    high.gain.value = eqMatch.highDb * 0.65;

    src.connect(low);
    low.connect(mid);
    mid.connect(high);
    high.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return encodeWavBlob(normalizeBuffer(rendered, -1.2), 16);
  } catch {
    return sourceBlob;
  }
}

function normalizeBuffer(buffer: AudioBuffer, targetPeakDb = -1): AudioBuffer {
  const targetLinear = Math.pow(10, targetPeakDb / 20);
  let maxVal = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const abs = Math.abs(data[i]);
      if (abs > maxVal) maxVal = abs;
    }
  }
  if (maxVal > 0.0001 && maxVal !== targetLinear) {
    const gain = Math.min(3.5, targetLinear / maxVal);
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.max(-1, Math.min(1, data[i] * gain));
      }
    }
  }
  return buffer;
}

export async function renderMasteredBuffer(
  sourceBlob: Blob,
  options: {
    sampleRate: number;
    mastering: MasteringPreset;
    normalize: boolean;
    speed?: number;
  }
): Promise<AudioBuffer> {
  const sourceBuffer = await decodeAudioBlob(sourceBlob);
  const speed = Math.max(0.75, Math.min(1.5, options.speed ?? 1));
  const outDuration = Math.max(0.05, sourceBuffer.duration / speed);
  const frameCount = Math.ceil(outDuration * options.sampleRate);

  const offline = new OfflineAudioContext(1, frameCount, options.sampleRate);
  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;
  src.playbackRate.value = speed;

  let currentNode: AudioNode = src;

  if (options.mastering === 'broadcast') {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 80;
    hp.Q.value = 0.7;

    const warm = offline.createBiquadFilter();
    warm.type = 'lowshelf';
    warm.frequency.value = 180;
    warm.gain.value = 2.0;

    const presence = offline.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 3200;
    presence.Q.value = 1.0;
    presence.gain.value = 2.4;

    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.knee.value = 18;
    comp.ratio.value = 3.2;
    comp.attack.value = 0.008;
    comp.release.value = 0.16;

    currentNode.connect(hp);
    hp.connect(warm);
    warm.connect(presence);
    presence.connect(comp);
    currentNode = comp;
  } else if (options.mastering === 'podcast') {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 95;
    hp.Q.value = 0.75;

    const lowClean = offline.createBiquadFilter();
    lowClean.type = 'peaking';
    lowClean.frequency.value = 320;
    lowClean.Q.value = 1.1;
    lowClean.gain.value = -1.6;

    const air = offline.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 4500;
    air.gain.value = 2.8;

    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -22;
    comp.knee.value = 12;
    comp.ratio.value = 4.2;
    comp.attack.value = 0.004;
    comp.release.value = 0.12;

    currentNode.connect(hp);
    hp.connect(lowClean);
    lowClean.connect(air);
    air.connect(comp);
    currentNode = comp;
  } else if (options.mastering === 'cinema') {
    const hp = offline.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 60;

    const chest = offline.createBiquadFilter();
    chest.type = 'lowshelf';
    chest.frequency.value = 140;
    chest.gain.value = 2.8;

    const silk = offline.createBiquadFilter();
    silk.type = 'highshelf';
    silk.frequency.value = 6500;
    silk.gain.value = 1.5;

    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 2.4;
    comp.attack.value = 0.015;
    comp.release.value = 0.24;

    currentNode.connect(hp);
    hp.connect(chest);
    chest.connect(silk);
    silk.connect(comp);
    currentNode = comp;
  }

  currentNode.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return options.normalize ? normalizeBuffer(rendered, -1.0) : rendered;
}

function writeAscii(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export function encodeWavBlob(buffer: AudioBuffer, bitDepth: 16 | 24): Blob {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * bytesPerSample;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      const intVal = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff);
      view.setUint8(offset, intVal & 0xff);
      view.setUint8(offset + 1, (intVal >> 8) & 0xff);
      view.setUint8(offset + 2, (intVal >> 16) & 0xff);
      offset += 3;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export function encodeMp3Blob(buffer: AudioBuffer, kbps: 192 | 320): Blob {
  const sampleRate = buffer.sampleRate;
  const floatSamples = buffer.getChannelData(0);
  const pcm = new Int16Array(floatSamples.length);
  for (let i = 0; i < floatSamples.length; i++) {
    const s = Math.max(-1, Math.min(1, floatSamples[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const blockSize = 1152;
  const mp3Parts: Uint8Array[] = [];

  for (let i = 0; i < pcm.length; i += blockSize) {
    const chunk = pcm.subarray(i, i + blockSize);
    const encoded = encoder.encodeBuffer(chunk);
    if (encoded.length > 0) {
      mp3Parts.push(new Uint8Array(encoded));
    }
  }
  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Parts.push(new Uint8Array(flushed));
  }

  return new Blob(mp3Parts as BlobPart[], { type: 'audio/mpeg' });
}

export async function exportAudioFile(
  sourceBlob: Blob,
  options: {
    format: ExportFormat;
    mastering: MasteringPreset;
    normalize: boolean;
    speed: number;
    fileNameBase: string;
  }
): Promise<{ blob: Blob; fileName: string; sizeBytes: number }> {
  const safeName = sanitizeFilename(options.fileNameBase);

  let sampleRate = 48000;
  let ext = 'wav';
  let outBlob: Blob;

  switch (options.format) {
    case 'wav-48-24':
      sampleRate = 48000;
      ext = 'wav';
      {
        const rendered = await renderMasteredBuffer(sourceBlob, {
          sampleRate,
          mastering: options.mastering,
          normalize: options.normalize,
          speed: options.speed,
        });
        outBlob = encodeWavBlob(rendered, 24);
      }
      break;
    case 'wav-44-16':
      sampleRate = 44100;
      ext = 'wav';
      {
        const rendered = await renderMasteredBuffer(sourceBlob, {
          sampleRate,
          mastering: options.mastering,
          normalize: options.normalize,
          speed: options.speed,
        });
        outBlob = encodeWavBlob(rendered, 16);
      }
      break;
    case 'wav-24-16':
      sampleRate = 24000;
      ext = 'wav';
      if (options.mastering === 'raw' && !options.normalize && Math.abs(options.speed - 1) < 0.01) {
        outBlob = sourceBlob;
      } else {
        const rendered = await renderMasteredBuffer(sourceBlob, {
          sampleRate,
          mastering: options.mastering,
          normalize: options.normalize,
          speed: options.speed,
        });
        outBlob = encodeWavBlob(rendered, 16);
      }
      break;
    case 'mp3-320':
      sampleRate = 44100;
      ext = 'mp3';
      {
        const rendered = await renderMasteredBuffer(sourceBlob, {
          sampleRate,
          mastering: options.mastering,
          normalize: options.normalize,
          speed: options.speed,
        });
        outBlob = encodeMp3Blob(rendered, 320);
      }
      break;
    case 'mp3-192':
      sampleRate = 44100;
      ext = 'mp3';
      {
        const rendered = await renderMasteredBuffer(sourceBlob, {
          sampleRate,
          mastering: options.mastering,
          normalize: options.normalize,
          speed: options.speed,
        });
        outBlob = encodeMp3Blob(rendered, 192);
      }
      break;
  }

  const fileName = `${safeName}_${options.format}.${ext}`;
  triggerDownload(outBlob, fileName);
  return { blob: outBlob, fileName, sizeBytes: outBlob.size };
}

export function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function countWords(text: string): number {
  const cleaned = text.replace(/<[^>]+>|\|[^|]+\|/g, ' ').trim();
  return cleaned ? cleaned.split(/\s+/).length : 0;
}

export function formatEstimatedDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

/**
 * Splits a long Hindi/Hinglish/English script cleanly along paragraph and sentence boundaries
 * (supporting Devanagari danda `।`, `.`, `!`, `?`) without cutting inside words or vocal cues.
 */
export function splitScriptIntoChunks(text: string, maxChunkChars = 2800): Array<{ text: string; pauseAfterSec: number }> {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkChars) {
    return [{ text: normalized, pauseAfterSec: 0 }];
  }

  const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks: Array<{ text: string; pauseAfterSec: number }> = [];
  let current = '';

  const pushCurrent = (pauseAfterSec: number) => {
    const trimmed = current.trim();
    if (trimmed) {
      chunks.push({ text: trimmed, pauseAfterSec });
    }
    current = '';
  };

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx];
    const isLastPara = pIdx === paragraphs.length - 1;

    if (para.length <= maxChunkChars) {
      if (current && current.length + 2 + para.length > maxChunkChars) {
        pushCurrent(0.28);
      }
      current = current ? `${current}\n\n${para}` : para;
      if (isLastPara) pushCurrent(0);
      continue;
    }

    // Paragraph itself exceeds maxChunkChars: split on sentence boundaries (including Hindi danda ।)
    if (current) pushCurrent(0.28);
    const sentences = para.split(/(?<=[।.!?;\n])\s+/).map((s) => s.trim()).filter(Boolean);

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sentence = sentences[sIdx];
      if (sentence.length <= maxChunkChars) {
        if (current && current.length + 1 + sentence.length > maxChunkChars) {
          pushCurrent(0.14);
        }
        current = current ? `${current} ${sentence}` : sentence;
      } else {
        // Ultra-long sentence without punctuation: split cleanly on whitespace
        if (current) pushCurrent(0.14);
        const words = sentence.split(/\s+/);
        for (const w of words) {
          if (current && current.length + 1 + w.length > maxChunkChars) {
            pushCurrent(0.08);
          }
          current = current ? `${current} ${w}` : w;
        }
      }
    }

    if (current) {
      pushCurrent(isLastPara ? 0 : 0.28);
    }
  }

  if (current) pushCurrent(0);
  if (chunks.length > 0) {
    chunks[chunks.length - 1].pauseAfterSec = 0;
  }
  return chunks;
}

interface ParsedWavPcm {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  pcmBytes: Uint8Array;
}

function parseWavPcmChunk(arrayBuffer: ArrayBuffer): ParsedWavPcm {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);
  const isRiff =
    arrayBuffer.byteLength >= 44 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;

  if (!isRiff) {
    // Fallback assume raw 24kHz 16-bit mono PCM
    return { sampleRate: 24000, numChannels: 1, bitsPerSample: 16, pcmBytes: bytes };
  }

  const numChannels = view.getUint16(22, true) || 1;
  const sampleRate = view.getUint32(24, true) || 24000;
  const bitsPerSample = view.getUint16(34, true) || 16;

  let offset = 12;
  while (offset + 8 <= arrayBuffer.byteLength) {
    const id = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') {
      const start = offset + 8;
      const end = Math.min(arrayBuffer.byteLength, start + size);
      return {
        sampleRate,
        numChannels,
        bitsPerSample,
        pcmBytes: bytes.subarray(start, end),
      };
    }
    offset += 8 + size + (size % 2);
  }

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    pcmBytes: bytes.subarray(44),
  };
}

/**
 * Concatenates multiple WAV blobs at the raw PCM byte level (zero re-encoding, minimal memory)
 * with optional short silent breath pauses between chunks.
 */
export async function stitchWavBlobs(
  parts: Array<{ blob: Blob; pauseAfterSec: number }>
): Promise<{ blob: Blob; durationSec: number; sampleRate: number; sizeBytes: number }> {
  if (parts.length === 0) {
    throw new Error('No audio chunks to combine.');
  }
  if (parts.length === 1) {
    const ab = await parts[0].blob.arrayBuffer();
    const parsed = parseWavPcmChunk(ab);
    const byteRate = parsed.sampleRate * parsed.numChannels * (parsed.bitsPerSample / 8);
    return {
      blob: parts[0].blob,
      durationSec: byteRate > 0 ? parsed.pcmBytes.byteLength / byteRate : 0,
      sampleRate: parsed.sampleRate,
      sizeBytes: parts[0].blob.size,
    };
  }

  const parsedParts: Array<{ pcm: ParsedWavPcm; pauseBytes: Uint8Array | null }> = [];
  let totalDataSize = 0;
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;

  for (let i = 0; i < parts.length; i++) {
    const ab = await parts[i].blob.arrayBuffer();
    const pcm = parseWavPcmChunk(ab);
    if (i === 0) {
      sampleRate = pcm.sampleRate;
      numChannels = pcm.numChannels;
      bitsPerSample = pcm.bitsPerSample;
    }
    const bytesPerSample = bitsPerSample / 8;
    const blockAlign = numChannels * bytesPerSample;
    totalDataSize += pcm.pcmBytes.byteLength;

    let pauseBytes: Uint8Array | null = null;
    if (parts[i].pauseAfterSec > 0 && i < parts.length - 1) {
      const frames = Math.round(parts[i].pauseAfterSec * sampleRate);
      pauseBytes = new Uint8Array(frames * blockAlign); // zero-filled silence
      totalDataSize += pauseBytes.byteLength;
    }

    parsedParts.push({ pcm, pauseBytes });
  }

  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const headerBuf = new ArrayBuffer(44);
  const view = new DataView(headerBuf);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + totalDataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, totalDataSize, true);

  const blobParts: BlobPart[] = [headerBuf];
  for (const part of parsedParts) {
    blobParts.push(new Uint8Array(part.pcm.pcmBytes) as BlobPart);
    if (part.pauseBytes) {
      blobParts.push(part.pauseBytes as BlobPart);
    }
  }

  const blob = new Blob(blobParts, { type: 'audio/wav' });
  return {
    blob,
    durationSec: byteRate > 0 ? totalDataSize / byteRate : 0,
    sampleRate,
    sizeBytes: blob.size,
  };
}

