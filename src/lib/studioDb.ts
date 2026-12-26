import { GeneratedTake, VoiceProfile } from '../types';

const DB_NAME = 'vaani_studio_db';
const DB_VERSION = 1;

const STORE_VOICES = 'cloned_voices';
const STORE_TAKES = 'generated_takes';
const STORE_BLOBS = 'audio_blobs';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_VOICES)) {
        db.createObjectStore(STORE_VOICES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TAKES)) {
        db.createObjectStore(STORE_TAKES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveClonedVoice(voice: VoiceProfile, sampleBlob?: Blob | null): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_VOICES, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_VOICES).put({ ...voice, isCloned: true, hasReferenceSample: Boolean(sampleBlob || voice.hasReferenceSample) });
    if (sampleBlob) {
      tx.objectStore(STORE_BLOBS).put(sampleBlob, `voice_sample:${voice.id}`);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllClonedVoices(): Promise<VoiceProfile[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VOICES, 'readonly');
      const req = tx.objectStore(STORE_VOICES).getAll();
      req.onsuccess = () => {
        const list = (req.result as VoiceProfile[]) || [];
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getVoiceSampleBlob(voiceId: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(`voice_sample:${voiceId}`);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteClonedVoice(voiceId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_VOICES, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_VOICES).delete(voiceId);
    tx.objectStore(STORE_BLOBS).delete(`voice_sample:${voiceId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveGeneratedTake(take: GeneratedTake, audioBlob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_TAKES, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_TAKES).put({ ...take, hasAudioBlob: true });
    tx.objectStore(STORE_BLOBS).put(audioBlob, `take_audio:${take.id}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAllGeneratedTakes(): Promise<GeneratedTake[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TAKES, 'readonly');
      const req = tx.objectStore(STORE_TAKES).getAll();
      req.onsuccess = () => {
        const list = (req.result as GeneratedTake[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function getTakeAudioBlob(takeId: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(`take_audio:${takeId}`);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deleteGeneratedTake(takeId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_TAKES, STORE_BLOBS], 'readwrite');
    tx.objectStore(STORE_TAKES).delete(takeId);
    tx.objectStore(STORE_BLOBS).delete(`take_audio:${takeId}`);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
