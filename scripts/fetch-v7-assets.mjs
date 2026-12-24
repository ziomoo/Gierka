import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const BASE_URL = (
  process.env.V7_ASSETS_BASE_URL ||
  'https://raw.githubusercontent.com/ziomoo/Gierka/main'
).replace(/\/+$/, '');

const ARCHIVE_NAMES = [
  'eternite-v7-01.zip',
  'eternite-v7-02.zip',
  'eternite-v7-03.zip',
  'eternite-v7-04.zip',
  'eternite-v7-05.zip',
  'eternite-v7-06.zip',
];

const STATE_FILE = path.join(PROJECT_ROOT, '.v7-assets-state.json');
const MANIFEST_PATH = path.join(PROJECT_ROOT, 'public', 'vehicles', 'manifest.json');
const MANIFEST_LOD1_PATH = path.join(PROJECT_ROOT, 'public', 'vehicles', 'manifest-lod1.json');
const ADAPTER_PATH = path.join(PROJECT_ROOT, 'src', 'three-adapter.mjs');

const ALLOWED_PREFIXES = ['public/vehicles/', 'src/three-adapter.mjs'];

function loadState() {
  try {
    if (!fs.existsSync(STATE_FILE)) return { archives: {} };
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || typeof parsed.archives !== 'object') {
      return { archives: {} };
    }
    return parsed;
  } catch {
    return { archives: {} };
  }
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

function isZipSignature(bytes) {
  if (!bytes || bytes.byteLength < 4) return false;
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

function validateAndResolveEntryPath(rawEntryName) {
  if (!rawEntryName || typeof rawEntryName !== 'string') {
    throw new Error('Archive contains an empty or non-string entry name.');
  }
  if (rawEntryName.includes('\0')) {
    throw new Error(`Archive entry contains null byte: ${JSON.stringify(rawEntryName)}`);
  }

  const normalizedSlashes = rawEntryName.replace(/\\/g, '/');
  if (
    normalizedSlashes.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalizedSlashes) ||
    normalizedSlashes.split('/').includes('..')
  ) {
    throw new Error(`Rejected unsafe archive entry path: ${rawEntryName}`);
  }

  // Strip trailing slash for directories
  const isDir = normalizedSlashes.endsWith('/');
  const cleanRel = path.posix.normalize(normalizedSlashes).replace(/^(\.\/)+/, '');
  if (!cleanRel || cleanRel === '.' || cleanRel.startsWith('..') || path.isAbsolute(cleanRel)) {
    throw new Error(`Rejected normalized path outside project root: ${rawEntryName}`);
  }

  const absTarget = path.resolve(PROJECT_ROOT, ...cleanRel.split('/'));
  const relFromRoot = path.relative(PROJECT_ROOT, absTarget);
  if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
    throw new Error(`Rejected path escaping project root: ${rawEntryName} -> ${absTarget}`);
  }

  const posixRel = relFromRoot.split(path.sep).join('/');
  return { posixRel, absTarget, isDir };
}

function isAllowedTarget(posixRel) {
  return ALLOWED_PREFIXES.some(
    (prefix) => posixRel === prefix || (prefix.endsWith('/') && posixRel.startsWith(prefix)),
  );
}

function isArchiveAlreadyComplete(archiveState) {
  if (!archiveState || typeof archiveState !== 'object' || !archiveState.files) {
    return false;
  }
  const entries = Object.entries(archiveState.files);
  if (entries.length === 0) return false;
  for (const [relPath, expectedSize] of entries) {
    if (typeof expectedSize !== 'number' || expectedSize < 0) return false;
    const absPath = path.resolve(PROJECT_ROOT, ...relPath.split('/'));
    if (!fs.existsSync(absPath)) return false;
    const stat = fs.statSync(absPath);
    if (!stat.isFile() || stat.size !== expectedSize) return false;
  }
  return true;
}

async function fetchArchive(archiveName) {
  const url = `${BASE_URL}/${archiveName}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    let res;
    try {
      res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'EterniteRacing-V7-AssetFetcher/1.0' },
      });
    } catch (err) {
      const cause = err && typeof err === 'object' && 'cause' in err ? String(err.cause) : '';
      throw new Error(
        `Network error while downloading ${url}: ${err instanceof Error ? err.message : String(err)}${cause ? ` (${cause})` : ''}`,
      );
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText} while downloading ${url}`);
    }

    const expectedLenHeader = res.headers.get('content-length');
    const expectedLen = expectedLenHeader ? Number(expectedLenHeader) : NaN;
    const arrayBuf = await res.arrayBuffer();
    const bytes = new Uint8Array(arrayBuf);

    if (bytes.byteLength === 0) {
      throw new Error(`Downloaded empty file from ${url}`);
    }
    if (Number.isFinite(expectedLen) && expectedLen > 0 && bytes.byteLength !== expectedLen) {
      throw new Error(
        `Incomplete download for ${url}: received ${bytes.byteLength} bytes, expected ${expectedLen} bytes`,
      );
    }
    if (!isZipSignature(bytes)) {
      const preview = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 120));
      throw new Error(
        `Invalid ZIP content from ${url} (missing PK signature). First bytes: ${JSON.stringify(preview)}`,
      );
    }

    return {
      url,
      bytes,
      etag: res.headers.get('etag') || '',
      byteLength: bytes.byteLength,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function extractArchive(archiveName, bytes) {
  let entries;
  try {
    entries = unzipSync(bytes);
  } catch (err) {
    throw new Error(
      `Failed to unzip ${archiveName}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const entryNames = Object.keys(entries).sort();
  if (entryNames.length === 0) {
    throw new Error(`Archive ${archiveName} is empty.`);
  }

  const extractedFiles = {};
  for (const rawName of entryNames) {
    const { posixRel, absTarget, isDir } = validateAndResolveEntryPath(rawName);
    if (isDir) continue;
    if (!isAllowedTarget(posixRel)) {
      throw new Error(
        `Archive ${archiveName} contains unexpected path outside public/vehicles/ or src/three-adapter.mjs: ${posixRel}`,
      );
    }

    const data = entries[rawName];
    if (!(data instanceof Uint8Array)) {
      throw new Error(`Invalid binary data for entry ${posixRel} in ${archiveName}`);
    }

    fs.mkdirSync(path.dirname(absTarget), { recursive: true });

    // Avoid clobbering an identical existing file with the same size
    const shouldWrite =
      !fs.existsSync(absTarget) || fs.statSync(absTarget).size !== data.byteLength;
    if (shouldWrite) {
      const tmpPath = `${absTarget}.tmp-${process.pid}`;
      fs.writeFileSync(tmpPath, data);
      fs.renameSync(tmpPath, absTarget);
    }

    extractedFiles[posixRel] = data.byteLength;
  }

  return extractedFiles;
}

function verifyExtractedAssets() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error(`Missing required manifest: ${path.relative(PROJECT_ROOT, MANIFEST_PATH)}`);
  }
  if (!fs.existsSync(ADAPTER_PATH)) {
    throw new Error(`Missing required wheel controller: ${path.relative(PROJECT_ROOT, ADAPTER_PATH)}`);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const entries = Array.isArray(manifest)
    ? manifest
    : Array.isArray(manifest.vehicles)
      ? manifest.vehicles
      : Array.isArray(manifest.models)
        ? manifest.models
        : [];

  let glbOk = 0;
  let glbMissing = [];
  let lod1Ok = 0;
  let lod1Missing = [];

  let lod1Map = new Map();
  if (fs.existsSync(MANIFEST_LOD1_PATH)) {
    const lod1Raw = JSON.parse(fs.readFileSync(MANIFEST_LOD1_PATH, 'utf8'));
    const lod1Entries = Array.isArray(lod1Raw)
      ? lod1Raw
      : Array.isArray(lod1Raw.vehicles)
        ? lod1Raw.vehicles
        : Array.isArray(lod1Raw.models)
          ? lod1Raw.models
          : [];
    for (const item of lod1Entries) {
      const key = item.id || item.file || item.filename || item.slug || '';
      const rel = item.path || item.url || item.model || item.file || item.filename || '';
      if (key && rel) lod1Map.set(key, rel);
    }
  }

  for (const item of entries) {
    const fileCandidate =
      item.file || item.filename || item.model || item.glb || item.path || '';
    const relGlb = fileCandidate.startsWith('public/')
      ? fileCandidate
      : fileCandidate.startsWith('models/')
        ? `public/vehicles/${fileCandidate}`
        : `public/vehicles/models/${path.posix.basename(fileCandidate)}`;
    const absGlb = path.resolve(PROJECT_ROOT, ...relGlb.split('/'));
    if (fs.existsSync(absGlb) && fs.statSync(absGlb).size > 0) {
      glbOk += 1;
    } else {
      glbMissing.push(relGlb);
    }

    const lod1Candidate =
      item.lod1 ||
      item.lod1File ||
      item.lod1Path ||
      lod1Map.get(item.id) ||
      `models-lod1/${path.posix.basename(relGlb)}`;
    const relLod1 = lod1Candidate.startsWith('public/')
      ? lod1Candidate
      : lod1Candidate.startsWith('models-lod1/')
        ? `public/vehicles/${lod1Candidate}`
        : `public/vehicles/models-lod1/${path.posix.basename(lod1Candidate)}`;
    const absLod1 = path.resolve(PROJECT_ROOT, ...relLod1.split('/'));
    if (fs.existsSync(absLod1) && fs.statSync(absLod1).size > 0) {
      lod1Ok += 1;
    } else {
      lod1Missing.push(relLod1);
    }
  }

  return { manifestCount: entries.length, glbOk, glbMissing, lod1Ok, lod1Missing };
}

async function main() {
  const force = process.argv.includes('--force');
  const state = force ? { archives: {} } : loadState();
  let downloadedCount = 0;
  let skippedCount = 0;

  for (const archiveName of ARCHIVE_NAMES) {
    const existing = state.archives[archiveName];
    if (!force && isArchiveAlreadyComplete(existing)) {
      skippedCount += 1;
      console.log(`[v7-assets] SKIP ${archiveName} (already extracted and verified)`);
      continue;
    }

    console.log(`[v7-assets] DOWNLOAD ${BASE_URL}/${archiveName} ...`);
    const dl = await fetchArchive(archiveName);
    const extractedFiles = extractArchive(archiveName, dl.bytes);
    state.archives[archiveName] = {
      url: dl.url,
      etag: dl.etag,
      byteLength: dl.byteLength,
      extractedAt: new Date().toISOString(),
      files: extractedFiles,
    };
    saveState(state);
    downloadedCount += 1;
    console.log(
      `[v7-assets] OK ${archiveName} (${(dl.byteLength / (1024 * 1024)).toFixed(2)} MB, ${Object.keys(extractedFiles).length} files)`,
    );
  }

  const check = verifyExtractedAssets();
  console.log(
    `[v7-assets] Summary: downloaded=${downloadedCount}, skipped=${skippedCount}, manifest=${check.manifestCount}, GLB=${check.glbOk}/${check.manifestCount}, LOD1=${check.lod1Ok}/${check.manifestCount}`,
  );

  if (check.glbMissing.length > 0 || check.lod1Missing.length > 0) {
    const details = [
      check.glbMissing.length ? `Missing GLB (${check.glbMissing.length}): ${check.glbMissing.join(', ')}` : '',
      check.lod1Missing.length ? `Missing LOD1 (${check.lod1Missing.length}): ${check.lod1Missing.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    throw new Error(`Asset verification failed: ${details}`);
  }
}

main().catch((err) => {
  console.error(`[v7-assets] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
