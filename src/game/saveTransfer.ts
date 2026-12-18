import { PlayerProgress } from './types';

const SAVE_TRANSFER_PREFIX = 'ZR2:';
const MIN_EXPORT_CODE_LENGTH = 250;
const BACKUP_STORAGE_KEY = 'zelbet_racing_backup_pre_import_v2';

function getSubtleCrypto(): SubtleCrypto | null {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  return null;
}

function getRandomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < len; i += 1) {
    out[i] = Math.floor(Math.random() * 256);
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const clean = str.replace(/\s+/g, '');
  const padLen = (4 - (clean.length % 4)) % 4;
  const b64 = clean.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function compactProgressForExport(progress: PlayerProgress): Record<string, unknown> {
  // Quantize ghost frames to compact floats to keep exported code practical yet accurate
  const compactGhosts: Record<string, unknown> = {};
  if (progress.ghostRuns) {
    for (const [trackId, run] of Object.entries(progress.ghostRuns)) {
      if (!run) continue;
      compactGhosts[trackId] = {
        carId: run.carId,
        adjustedTimeSec: Math.round(run.adjustedTimeSec * 1000) / 1000,
        frames: run.frames.slice(0, 600).map((f) => [
          Math.round(f.t * 100) / 100,
          Math.round(f.x * 100) / 100,
          Math.round(f.y * 100) / 100,
          Math.round(f.z * 100) / 100,
          Math.round(f.h * 1000) / 1000,
          Math.round(f.p * 1000) / 1000,
          Math.round(f.r * 1000) / 1000,
        ]),
      };
    }
  }

  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    data: {
      ...progress,
      ghostRuns: compactGhosts,
    },
  };
}

function restoreProgressFromEnvelope(
  envelope: Record<string, unknown>,
  normalizeFn: (raw: Partial<PlayerProgress>) => PlayerProgress,
): PlayerProgress | null {
  if (!envelope || typeof envelope !== 'object') return null;
  const schemaVersion = envelope.schemaVersion;
  if (schemaVersion !== 2 && schemaVersion !== 1) return null;
  const rawData = (schemaVersion === 2 ? envelope.data : envelope) as Record<string, unknown> | undefined;
  if (!rawData || typeof rawData !== 'object') return null;
  if (typeof rawData.cash !== 'number' || !Array.isArray(rawData.ownedCars)) return null;

  // Expand compact ghost frames back to GhostFrame objects
  const restoredGhosts: PlayerProgress['ghostRuns'] = {};
  if (rawData.ghostRuns && typeof rawData.ghostRuns === 'object') {
    for (const [trackId, runAny] of Object.entries(rawData.ghostRuns as Record<string, unknown>)) {
      if (!runAny || typeof runAny !== 'object') continue;
      const runObj = runAny as Record<string, unknown>;
      const rawFrames = Array.isArray(runObj.frames) ? runObj.frames : [];
      const frames = rawFrames
        .map((fr) => {
          if (Array.isArray(fr) && fr.length >= 7) {
            return {
              t: Number(fr[0]) || 0,
              x: Number(fr[1]) || 0,
              y: Number(fr[2]) || 0,
              z: Number(fr[3]) || 0,
              h: Number(fr[4]) || 0,
              p: Number(fr[5]) || 0,
              r: Number(fr[6]) || 0,
            };
          }
          if (fr && typeof fr === 'object') {
            const f = fr as Record<string, unknown>;
            return {
              t: Number(f.t) || 0,
              x: Number(f.x) || 0,
              y: Number(f.y) || 0,
              z: Number(f.z) || 0,
              h: Number(f.h) || 0,
              p: Number(f.p) || 0,
              r: Number(f.r) || 0,
            };
          }
          return null;
        })
        .filter((v): v is NonNullable<typeof v> => v !== null);

      restoredGhosts[trackId as keyof PlayerProgress['ghostRuns']] = {
        carId: runObj.carId as PlayerProgress['selectedCar'],
        adjustedTimeSec: Number(runObj.adjustedTimeSec) || 0,
        frames,
      };
    }
  }

  return normalizeFn({
    ...(rawData as Partial<PlayerProgress>),
    ghostRuns: restoredGhosts,
  });
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  if (!subtle) {
    throw new Error('Brak wsparcia WebCrypto w tym środowisku.');
  }
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer,
      iterations: 60000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Generates an encrypted & authenticated password-protected save code (always >= 250 chars).
 */
export async function exportEncryptedSaveCode(
  progress: PlayerProgress,
  password: string,
): Promise<string> {
  const trimmedPwd = password.trim();
  if (trimmedPwd.length < 4) {
    throw new Error('Hasło musi mieć co najmniej 4 znaki.');
  }

  const envelope = compactProgressForExport(progress);
  let json = JSON.stringify(envelope);
  // Guarantee encoded base64 length cleanly exceeds 250 chars even on minimal fresh saves
  if (json.length < 180) {
    (envelope as Record<string, unknown>).integrityPad = 'ZELBET-RACING-V2-SAVE-GUARD-'.repeat(4);
    json = JSON.stringify(envelope);
  }

  const subtle = getSubtleCrypto();
  if (!subtle) {
    throw new Error('Szyfrowanie zapisu wymaga obsługi WebCrypto.');
  }

  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const key = await deriveAesKey(trimmedPwd, salt);
  const ptBytes = new TextEncoder().encode(json);
  const ctBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer,
    },
    key,
    ptBytes,
  );
  const ctBytes = new Uint8Array(ctBuf);

  // Format: [version=2 (1 byte)] [salt (16)] [iv (12)] [ciphertext+gcmTag]
  const packed = new Uint8Array(1 + salt.length + iv.length + ctBytes.length);
  packed[0] = 2;
  packed.set(salt, 1);
  packed.set(iv, 1 + salt.length);
  packed.set(ctBytes, 1 + salt.length + iv.length);

  let code = `${SAVE_TRANSFER_PREFIX}${toBase64Url(packed)}`;
  if (code.length < MIN_EXPORT_CODE_LENGTH) {
    // Re-encode with extra integrity pad if ever short
    (envelope as Record<string, unknown>).integrityPad = 'ZELBET-RACING-V2-'.repeat(10);
    const paddedBytes = new TextEncoder().encode(JSON.stringify(envelope));
    const paddedCt = new Uint8Array(
      await subtle.encrypt(
        { name: 'AES-GCM', iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer },
        key,
        paddedBytes,
      ),
    );
    const packedPadded = new Uint8Array(1 + salt.length + iv.length + paddedCt.length);
    packedPadded[0] = 2;
    packedPadded.set(salt, 1);
    packedPadded.set(iv, 1 + salt.length);
    packedPadded.set(paddedCt, 1 + salt.length + iv.length);
    code = `${SAVE_TRANSFER_PREFIX}${toBase64Url(packedPadded)}`;
  }

  return code;
}

export function backupCurrentSaveToStorage(progress: PlayerProgress): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(BACKUP_STORAGE_KEY, JSON.stringify(progress));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function importEncryptedSaveCode(
  code: string,
  password: string,
  currentProgress: PlayerProgress,
  normalizeFn: (raw: Partial<PlayerProgress>) => PlayerProgress,
): Promise<{ ok: true; progress: PlayerProgress } | { ok: false; error: string }> {
  const cleanCode = code.trim();
  const cleanPwd = password.trim();

  if (!cleanCode.startsWith(SAVE_TRANSFER_PREFIX)) {
    return { ok: false, error: 'Nieprawidłowy format kodu (musi zaczynać się od ZR2:).' };
  }
  if (cleanCode.length < 48) {
    return { ok: false, error: 'Kod zapisu jest niekompletny lub uszkodzony.' };
  }
  if (cleanPwd.length < 4) {
    return { ok: false, error: 'Podaj hasło użyte przy generowaniu kodu (min. 4 znaki).' };
  }

  const subtle = getSubtleCrypto();
  if (!subtle) {
    return { ok: false, error: 'Przeglądarka nie obsługuje WebCrypto AES-GCM.' };
  }

  try {
    const packed = fromBase64Url(cleanCode.slice(SAVE_TRANSFER_PREFIX.length));
    if (packed.length < 1 + 16 + 12 + 24 || packed[0] !== 2) {
      return { ok: false, error: 'Nieobsługiwana wersja lub uszkodzony kod zapisu.' };
    }
    const salt = packed.slice(1, 17);
    const iv = packed.slice(17, 29);
    const ct = packed.slice(29);

    const key = await deriveAesKey(cleanPwd, salt);
    const ptBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
    const jsonStr = new TextDecoder().decode(ptBuf);
    const envelope = JSON.parse(jsonStr) as Record<string, unknown>;
    const restored = restoreProgressFromEnvelope(envelope, normalizeFn);
    if (!restored) {
      return { ok: false, error: 'Struktura zapisu w kodzie jest nieprawidłowa.' };
    }

    // Only back up current save once decryption + schema validation completely succeeded
    backupCurrentSaveToStorage(currentProgress);
    return { ok: true, progress: restored };
  } catch {
    return {
      ok: false,
      error: 'Błędne hasło lub uszkodzony kod zapisu — obecny postęp nie został zmieniony.',
    };
  }
}
