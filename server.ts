import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared general Gemini client (gemini-helium)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated audio client for Gemini 3.5 Transcribe & Gemini 3.8 TTS (v1beta required)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_BASE_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp3',
  'audio/mpeg',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/flac',
]);

function normalizeAudioMime(mime: string | undefined): string {
  if (!mime) return 'audio/wav';
  const cleaned = mime.split(';')[0].trim().toLowerCase();
  if (cleaned === 'audio/x-wav' || cleaned === 'audio/wave') return 'audio/wav';
  if (cleaned === 'audio/x-m4a' || cleaned === 'audio/m4a') return 'audio/mp4';
  if (cleaned === 'audio/mpeg') return 'audio/mp3';
  if (ALLOWED_AUDIO_MIMES.has(cleaned)) return cleaned;
  return 'audio/wav';
}

function getApiErrorInfo(err: unknown): { status: number; message: string } {
  const anyErr = err as { status?: number; code?: number; message?: string } | undefined;
  const rawMessage = anyErr?.message || 'Unexpected server error while calling the speech service.';
  let status = typeof anyErr?.status === 'number' ? anyErr.status : 500;
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID') || status === 401 || status === 403) {
    status = 403;
    return {
      status,
      message: 'API key permission error. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || status === 429) {
    status = 429;
    return {
      status,
      message: 'Rate limit or quota reached. Wait a moment and try again, or verify your billing tier in Settings > Secrets.',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: rawMessage };
}

function sanitizeLanguage(lang: unknown): string | undefined {
  if (typeof lang !== 'string') return undefined;
  if (lang === 'auto' || lang.trim() === '') return undefined;
  const allowed = new Set(['hi-IN', 'pa-IN', 'en-IN', 'en-US', 'en-GB']);
  return allowed.has(lang) ? lang : undefined;
}

function buildVoiceDirectionPrompt(opts: {
  personaStyle?: string;
  emotionPrompt?: string;
  intensity?: string;
  pace?: string;
  language?: string;
  styleNotes?: string;
}): string {
  const parts: string[] = [];

  if (opts.personaStyle?.trim()) {
    parts.push(`Voice persona & acoustic profile: ${opts.personaStyle.trim()}`);
  }

  if (opts.language === 'hi-IN') {
    parts.push('Speak in natural, idiomatic Hindi (Devanagari/Hinglish) with authentic native Indian pronunciation and crisp consonant articulation.');
  } else if (opts.language === 'pa-IN') {
    parts.push('Speak in authentic, natural, idiomatic Punjabi (Gurmukhi or Roman Punjabi) with genuine native Majhi/Doabi Punjabi pronunciation, natural tonal pitch inflections (tone marks/emphasis), crisp consonants, and warm earthy cadence.');
  } else if (opts.language === 'en-IN') {
    parts.push('Speak in polished, natural Indian English with authentic cadence and clear articulation.');
  } else if (opts.language === 'en-GB') {
    parts.push('Speak in crisp British English with natural intonation.');
  } else if (opts.language === 'en-US') {
    parts.push('Speak in natural, expressive American English.');
  } else {
    parts.push('Seamlessly pronounce Hindi, Punjabi, and English words with natural native cadence when code-switching.');
  }

  if (opts.emotionPrompt?.trim()) {
    const intensityWord =
      opts.intensity === 'subtle'
        ? 'with subtle, restrained nuance'
        : opts.intensity === 'expressive'
          ? 'with rich, heightened emotional commitment'
          : opts.intensity === 'theatrical'
            ? 'with bold, theatrical, cinematic emotional intensity'
            : 'with balanced, believable human emotion';
    parts.push(`Emotional delivery (${intensityWord}): ${opts.emotionPrompt.trim()}`);
  }

  const paceMap: Record<string, string> = {
    slow: 'Slow, deliberate, unhurried pace with resonant pauses.',
    measured: 'Measured, composed, thoughtfully paced delivery.',
    natural: 'Natural conversational pacing with organic breathing.',
    brisk: 'Brisk, crisp, engaging rhythm with tight pauses.',
    energetic: 'Dynamic, energetic, upbeat pacing with punchy emphasis.',
  };
  if (opts.pace && paceMap[opts.pace]) {
    parts.push(paceMap[opts.pace]);
  }

  if (opts.styleNotes?.trim()) {
    parts.push(`Additional director note: ${opts.styleNotes.trim()}`);
  }

  return parts.join(' ');
}

function wavDurationAndMetaFromBase64(b64: string): { sizeBytes: number; durationSec: number; sampleRate: number } {
  const buf = Buffer.from(b64, 'base64');
  const sizeBytes = buf.byteLength;
  let sampleRate = 24000;
  let byteRate = 48000;
  if (sizeBytes >= 44 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') {
    sampleRate = buf.readUInt32LE(24) || 24000;
    byteRate = buf.readUInt32LE(28) || sampleRate * 2;
    // Locate data chunk size reliably
    let offset = 12;
    let dataSize = Math.max(0, sizeBytes - 44);
    while (offset + 8 <= sizeBytes) {
      const chunkId = buf.toString('ascii', offset, offset + 4);
      const chunkSize = buf.readUInt32LE(offset + 4);
      if (chunkId === 'data') {
        dataSize = Math.min(chunkSize, sizeBytes - offset - 8);
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
    return {
      sizeBytes,
      sampleRate,
      durationSec: byteRate > 0 ? dataSize / byteRate : 0,
    };
  }
  return {
    sizeBytes,
    sampleRate,
    durationSec: sizeBytes / 48000,
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Single-Speaker & Multi-Speaker Expressive TTS
  app.post('/api/tts/generate', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY is not configured in the server environment.' });
        return;
      }

      const {
        mode = 'single',
        text,
        baseVoice = 'Kore',
        personaStyle = '',
        emotionPrompt = '',
        intensity = 'balanced',
        pace = 'natural',
        language = 'auto',
        styleNotes = '',
        model = 'gemini-3.8-flash-tts',
        turns,
      } = req.body ?? {};

      const selectedModel =
        model === 'gemini-3.8-flash-lite-tts' ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';

      if (mode === 'dialogue') {
        if (!Array.isArray(turns) || turns.length === 0) {
          res.status(400).json({ error: 'Please provide at least one dialogue turn.' });
          return;
        }
        const cleanedTurns = turns
          .filter((t) => t && typeof t.text === 'string' && t.text.trim().length > 0)
          .slice(0, 24);

        if (cleanedTurns.length === 0) {
          res.status(400).json({ error: 'Dialogue turns cannot be empty.' });
          return;
        }

        // Map unique speaker names to allowed Gemini voices (multi-speaker screenplay uses gemini-3.8-flash-tts)
        const speakerVoiceMap = new Map<string, string>();
        const inputBlocks = cleanedTurns.map((turn, idx) => {
          const speakerName = String(turn.speakerName || `Speaker ${idx + 1}`).trim().slice(0, 32);
          const candidateVoice = String(turn.baseVoice || 'Kore');
          const safeVoice = ALLOWED_BASE_VOICES.has(candidateVoice) ? candidateVoice : 'Kore';
          if (!speakerVoiceMap.has(speakerName)) {
            speakerVoiceMap.set(speakerName, safeVoice);
          }
          const direction = buildVoiceDirectionPrompt({
            personaStyle: typeof turn.personaStyle === 'string' ? turn.personaStyle : '',
            emotionPrompt: typeof turn.emotionPrompt === 'string' ? turn.emotionPrompt : '',
            intensity,
            pace,
            language: sanitizeLanguage(language),
            styleNotes,
          });
          return {
            type: 'text' as const,
            text: `${speakerName}: ${turn.text.trim()}`,
            annotations: [
              {
                type: 'speech_metadata' as const,
                speaker: speakerName,
                style: direction || 'Natural, expressive human dialogue',
              },
            ],
          };
        });

        const speakers = Array.from(speakerVoiceMap.entries()).map(([speaker, voice]) => ({
          speaker,
          voice,
        }));

        // If only 1 unique speaker in dialogue mode, handle cleanly as single speaker
        const interaction =
          speakers.length >= 2
            ? await audioAi.interactions.create({
                model: 'gemini-3.8-flash-tts',
                input: inputBlocks,
                response_format: { type: 'audio' },
                generation_config: {
                  speech_config: {
                    speakers,
                  },
                },
                store: false,
              })
            : await audioAi.interactions.create({
                model: 'gemini-3.8-flash-tts',
                input: inputBlocks.map((b) => ({
                  type: 'text' as const,
                  text: b.text.replace(/^[^:]+:\s*/, ''),
                  annotations: [
                    {
                      type: 'speech_metadata' as const,
                      style: b.annotations[0].style,
                    },
                  ],
                })),
                response_format: { type: 'audio' },
                generation_config: {
                  speech_config: [
                    {
                      ...(sanitizeLanguage(language) ? { language: sanitizeLanguage(language) } : {}),
                      voice: speakers[0]?.voice || 'Kore',
                    },
                  ],
                },
                store: false,
              });

        const audio = interaction.output_audio;
        if (!audio?.data) {
          res.status(502).json({ error: 'No audio was returned by the speech synthesis model.' });
          return;
        }
        const meta = wavDurationAndMetaFromBase64(audio.data);
        res.json({
          audioBase64: audio.data,
          mimeType: audio.mime_type || 'audio/wav',
          ...meta,
          modelUsed: 'gemini-3.8-flash-tts',
        });
        return;
      }

      // Single-speaker mode
      if (typeof text !== 'string' || text.trim().length === 0) {
        res.status(400).json({ error: 'Please enter a script to synthesize.' });
        return;
      }
      const wordCount = text.replace(/<[^>]+>|\|[^|]+\|/g, ' ').trim().split(/\s+/).filter(Boolean).length;
      if (wordCount > 20000 || text.length > 200000) {
        res.status(400).json({ error: 'Script exceeds the maximum limit of 20,000 words.' });
        return;
      }

      const safeVoice = ALLOWED_BASE_VOICES.has(String(baseVoice)) ? String(baseVoice) : 'Kore';
      const safeLanguage = sanitizeLanguage(language);
      const direction = buildVoiceDirectionPrompt({
        personaStyle,
        emotionPrompt,
        intensity,
        pace,
        language: safeLanguage,
        styleNotes,
      });

      const interaction = await audioAi.interactions.create({
        model: selectedModel,
        input: [
          {
            type: 'text',
            text: text.trim(),
            annotations: [
              {
                type: 'speech_metadata',
                style: direction || 'Clear, expressive, natural voice-over delivery',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              ...(safeLanguage ? { language: safeLanguage } : {}),
              voice: safeVoice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'No audio was returned by the speech synthesis model.' });
        return;
      }

      const meta = wavDurationAndMetaFromBase64(audio.data);
      res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        ...meta,
        modelUsed: selectedModel,
      });
    } catch (err) {
      console.error('[TTS Error]', err);
      const info = getApiErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // 2. Analyze Uploaded / Recorded Voice Sample for Persona Cloning
  app.post('/api/voice/analyze', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY is not configured in the server environment.' });
        return;
      }

      const { audioBase64, mimeType, fileName, acousticFeatures } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || audioBase64.length < 100) {
        res.status(400).json({ error: 'Please provide a valid audio sample.' });
        return;
      }
      if (audioBase64.length > 18 * 1024 * 1024) {
        res.status(400).json({ error: 'Audio sample is too large. Please keep samples under ~12 MB (10–60 seconds).' });
        return;
      }

      const normalizedMime = normalizeAudioMime(typeof mimeType === 'string' ? mimeType : undefined);

      // Build measured signal hints from client-side Web Audio analysis for sharper base-voice matching
      const signalHints: string[] = [];
      if (acousticFeatures && typeof acousticFeatures === 'object') {
        if (typeof acousticFeatures.medianPitchHz === 'number' && acousticFeatures.medianPitchHz > 0) {
          const hz = acousticFeatures.medianPitchHz;
          const rangeNote =
            hz < 125
              ? 'low male bass/baritone range — strongly prefer Charon or Fenrir'
              : hz < 168
                ? 'mid male tenor/baritone range — prefer Puck, Charon, or Fenrir'
                : hz < 210
                  ? 'alto / low-female or bright-male range — carefully verify speaker gender from audio (Kore for female, Puck for male)'
                  : 'higher female mezzo/soprano range — strongly prefer Kore or Zephyr';
          signalHints.push(`Measured median fundamental pitch (F0): ${hz} Hz (${rangeNote}).`);
        }
        if (typeof acousticFeatures.pitchVariation === 'string') {
          signalHints.push(`Pitch expressiveness: ${acousticFeatures.pitchVariation}.`);
        }
        if (typeof acousticFeatures.brightnessLabel === 'string') {
          signalHints.push(`Spectral tone brightness: ${acousticFeatures.brightnessLabel}.`);
        }
        if (typeof acousticFeatures.activeSpeechRatio === 'number') {
          const pauseFeel =
            acousticFeatures.activeSpeechRatio < 0.65
              ? 'Frequent deliberate pauses'
              : acousticFeatures.activeSpeechRatio > 0.85
                ? 'Continuous brisk flow'
                : 'Balanced natural pauses';
          signalHints.push(`Pause rhythm: ${pauseFeel} (${Math.round(acousticFeatures.activeSpeechRatio * 100)}% active speech).`);
        }
        if (typeof acousticFeatures.dynamicRangeDb === 'number') {
          signalHints.push(`Vocal dynamic range: ~${acousticFeatures.dynamicRangeDb} dB.`);
        }
        if (acousticFeatures.eqMatch && typeof acousticFeatures.eqMatch === 'object') {
          const { lowDb, midDb, highDb } = acousticFeatures.eqMatch;
          signalHints.push(
            `3-band tonal balance relative to neutral voice: Low (80-400Hz) ${lowDb >= 0 ? '+' : ''}${lowDb} dB, Mid (400-2kHz) ${midDb >= 0 ? '+' : ''}${midDb} dB, High (2-6kHz) ${highDb >= 0 ? '+' : ''}${highDb} dB.`
          );
        }
      }

      // Run transcription & multimodal voice persona profiling IN PARALLEL to cut wait time roughly in half
      const transcribePromise = audioAi.interactions
        .create({
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: audioBase64,
              mime_type: normalizedMime,
            },
            {
              type: 'text',
              text: 'Transcribe this audio accurately in its original language (Hindi in Devanagari, Punjabi in Gurmukhi, English in Latin script, or natural Hinglish). Return only the transcript.',
            },
          ],
          store: false,
        })
        .then((r) => (r.output_text || '').trim())
        .catch((transcribeErr) => {
          console.warn('[Transcribe fallback warning]', transcribeErr);
          return '';
        });

      const profilePromise = ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: normalizedMime,
          },
          {
            type: 'text',
            text:
              `Listen with extreme precision to the exact speaker in this audio sample${fileName ? ` (file: ${fileName})` : ''}.\n` +
              (signalHints.length > 0 ? `\nMeasured acoustic signal data:\n- ${signalHints.join('\n- ')}\n` : '') +
              '\nYour job is to produce the MOST FAITHFUL, ultra-detailed voice design profile possible so a TTS synthesizer reproduces this exact speaker persona, age, gender, accent, resonance, pacing, breathiness, and pronunciation habits in Hindi, Punjabi, Hinglish, and English without drifting.\n' +
              'Pick the single closest matching base voice from ONLY these 5 options based on measured pitch (F0), gender, vocal age, weight, and resonance:\n' +
              '- Kore: warm, clear, expressive female alto/mezzo (balanced, articulate, soothing)\n' +
              '- Zephyr: bright, light, youthful female/child voice (lively, airy, young)\n' +
              '- Puck: expressive, friendly mid-range male/young male voice (conversational, agile, storytelling)\n' +
              '- Charon: deep, calm, resonant lower male/mature male voice (documentary, grounded, wise)\n' +
              '- Fenrir: bold, textured, strong male baritone/raspy elder (commanding, dramatic, gravelly)\n\n' +
              'In `stylePrompt` (4-5 dense sentences of direct voice direction), specify:\n' +
              '1. Exact perceived age and vocal maturity (e.g., 10-year-old child, 28-year-old woman, 68-year-old grandfather).\n' +
              '2. Exact pitch placement, chest vs head resonance, nasality, warmth, breathiness, grit, or rasp.\n' +
              '3. Exact regional accent & phonetic habits (e.g., Majhi/Doabi/Malwai Punjabi tone, Mumbai/Delhi/Lucknow Hindi consonant crispness, aspirated sounds, English vowel flavor).\n' +
              '4. Exact speaking tempo, pause placement, pitch contour on sentence endings, and emotional baseline.\n' +
              '5. Microphone closeness and room tone dryness.\n' +
              'Do NOT mention cloning or analysis — write pure direct voice performance direction.',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedName: { type: 'string', description: 'Short 2-word persona name fitting the voice, e.g., Warm Storyteller' },
              gender: { type: 'string', enum: ['Male', 'Female', 'Neutral'] },
              estimatedAge: { type: 'integer', description: 'Estimated speaker age in years between 10 and 80' },
              ageGroup: {
                type: 'string',
                enum: ['Child', 'Teen', 'Young Adult', 'Adult', 'Mature', 'Senior', 'Elder'],
              },
              register: { type: 'string', description: 'e.g., Deep Baritone, Warm Alto, Bright Tenor, Clear Mezzo' },
              accent: { type: 'string', description: 'Detected accent, e.g., Urban Delhi Hindi-English, Soft Mumbai Hinglish, Neutral Indian English, British RP' },
              timbre: { type: 'string', description: '3-6 words describing exact vocal texture, e.g., Silky, airy, light chest warmth' },
              cadence: { type: 'string', description: '3-6 words describing pacing & rhythm, e.g., Measured with gentle pauses' },
              recommendedBaseVoice: { type: 'string', enum: ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'] },
              primaryLanguages: {
                type: 'array',
                items: { type: 'string', enum: ['Hindi', 'Punjabi', 'English', 'Hinglish'] },
              },
              stylePrompt: { type: 'string', description: 'Rich 4-5 sentence ultra-specific TTS voice design instruction faithfully capturing age, pitch, timbre, accent, phonetic habits, resonance, cadence, and baseline tone.' },
              description: { type: 'string', description: 'Concise 1-sentence human-readable summary of the cloned voice profile.' },
              bestFor: { type: 'string', description: '2-4 ideal use cases, e.g., Hindi stories, YouTube explainers, reels' },
            },
            required: [
              'suggestedName',
              'gender',
              'estimatedAge',
              'ageGroup',
              'register',
              'accent',
              'timbre',
              'cadence',
              'recommendedBaseVoice',
              'primaryLanguages',
              'stylePrompt',
              'description',
              'bestFor',
            ],
          },
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const [transcript, profileInteraction] = await Promise.all([transcribePromise, profilePromise]);

      const rawJson = (profileInteraction.output_text || '{}').trim();
      const parsed = JSON.parse(rawJson);

      if (!ALLOWED_BASE_VOICES.has(parsed.recommendedBaseVoice)) {
        parsed.recommendedBaseVoice = parsed.gender === 'Female' ? 'Kore' : 'Charon';
      }

      if (typeof parsed.estimatedAge === 'number') {
        parsed.estimatedAge = Math.max(10, Math.min(80, Math.round(parsed.estimatedAge)));
      }

      res.json({
        transcript,
        ...parsed,
        ...(acousticFeatures ? { acousticFeatures } : {}),
      });
    } catch (err) {
      console.error('[Voice Analyze Error]', err);
      const info = getApiErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // 3. Script Polish, Emotion Cueing & Hindi/English/Hinglish Adaptation
  app.post('/api/script/enhance', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY is not configured in the server environment.' });
        return;
      }

      const { text, action, emotionLabel = 'Expressive' } = req.body ?? {};
      if (typeof text !== 'string' || text.trim().length === 0) {
        res.status(400).json({ error: 'Enter some script text first.' });
        return;
      }

      const actionInstructions: Record<string, string> = {
        polish:
          'Rewrite this voice-over script so it sounds remarkably natural, human, and rhythmic when spoken aloud (like a top ElevenLabs/studio scriptwriter). Use natural pauses (`...`, `—`), contractions where natural, and sprinkle 1 to 3 subtle vocal cues ONLY where genuinely natural (allowed cues: `<breath>`, `<laugh>`, `<gasp>`, `<sigh>`). Keep the SAME language as the input (Hindi Devanagari stays Hindi Devanagari, Punjabi Gurmukhi stays Punjabi Gurmukhi, English stays English, Hinglish stays Hinglish).',
        to_hindi:
          'Adapt and translate this script into natural, idiomatic, emotionally rich spoken Hindi in Devanagari script. Avoid stiff textbook/Google-Translate phrasing; write the way an elite Mumbai/Delhi voice artist actually speaks. Preserve any vocal cues like `<breath>` or `<laugh>`.',
        to_punjabi:
          'Adapt and translate this script into natural, idiomatic, emotionally rich spoken Punjabi in Gurmukhi script (ਪੰਜਾਬੀ). Avoid stiff literal translations; write the way an authentic Punjabi storyteller or radio host naturally speaks. Preserve any vocal cues like `<breath>` or `<laugh>`.',
        to_english:
          'Adapt and translate this script into natural, crisp, emotionally engaging spoken English suitable for studio voice-over. Preserve meaning, rhythm, and emotional weight. Preserve any vocal cues like `<breath>` or `<laugh>`.',
        to_hinglish:
          'Adapt this script into natural, modern conversational Hinglish (Roman script, blending Hindi and English seamlessly like top Indian creators, podcasters, and ad campaigns). Add light natural rhythm and pauses.',
        add_cues:
          `Keep the exact wording and language nearly identical, but enrich the spoken punctuation, dramatic pauses (\`...\`), and insert tasteful vocal cues (\`<breath>\`, \`<laugh>\`, \`<gasp>\`, \`<sigh>\`) matching a "${emotionLabel}" delivery.`,
      };

      const instruction = actionInstructions[String(action)] || actionInstructions.polish;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'You are an award-winning Hindi, Punjabi & English voice-over director and scriptwriter. Return only valid JSON matching the requested schema.',
        input: `${instruction}\n\nTarget emotion: ${emotionLabel}\n\nScript:\n${text.trim()}`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              script: { type: 'string', description: 'The refined voice-over script ready for TTS.' },
              directorNote: { type: 'string', description: 'A concise 1-sentence direction note for the voice actor.' },
            },
            required: ['script', 'directorNote'],
          },
        },
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const parsed = JSON.parse((interaction.output_text || '{}').trim());
      if (!parsed.script || typeof parsed.script !== 'string') {
        res.status(502).json({ error: 'Failed to generate refined script.' });
        return;
      }

      res.json({
        script: parsed.script,
        directorNote: parsed.directorNote || '',
      });
    } catch (err) {
      console.error('[Script Enhance Error]', err);
      const info = getApiErrorInfo(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Vite dev middleware or production static serving
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vaani Studio server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
