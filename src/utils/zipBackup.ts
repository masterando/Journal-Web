import JSZip from 'jszip';
import { JournalDataV9 } from '../types/journal';
import { isIdbImagePointer } from './imageStore';
import { normalizeBackupData } from './storage';

const DATA_IMAGE_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/;

function mimeToExt(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'jpg';
  if (lower === 'image/webp') return 'webp';
  if (lower === 'image/gif') return 'gif';
  if (lower === 'image/bmp') return 'bmp';
  return 'png';
}

function extToMime(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  return 'image/png';
}

function sanitizeFileSegment(id: string): string {
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'trade';
}

export interface ZipExportResult {
  blob: Blob;
  filename: string;
  tradeCount: number;
  photoCount: number;
}

export interface ZipImportResult {
  data: JournalDataV9;
  tradeCount: number;
  photoCount: number;
}

/**
 * Exports a full Android BackupManager.kt-compatible ZIP archive containing:
 * - backup.json (JournalDataV9 with relative `screenshots/...` image paths, no local API keys)
 * - screenshots/<tradeId>_before.<ext> and screenshots/<tradeId>_after.<ext>
 */
export async function exportFullZipBackup(data: JournalDataV9): Promise<ZipExportResult> {
  const zip = new JSZip();
  let photoCount = 0;

  const exportedTrades = data.trades.map((trade) => {
    const safeId = sanitizeFileSegment(trade.id);
    let screenshotPath = trade.screenshotPath || '';
    let afterScreenshotPath = trade.afterScreenshotPath || '';

    const beforeMatch = screenshotPath.match(DATA_IMAGE_RE);
    if (beforeMatch) {
      const ext = mimeToExt(beforeMatch[1]);
      const relPath = `screenshots/${safeId}_before.${ext}`;
      zip.file(relPath, beforeMatch[2], { base64: true });
      screenshotPath = relPath;
      photoCount++;
    } else if (isIdbImagePointer(screenshotPath)) {
      screenshotPath = '';
    }

    const afterMatch = afterScreenshotPath.match(DATA_IMAGE_RE);
    if (afterMatch) {
      const ext = mimeToExt(afterMatch[1]);
      const relPath = `screenshots/${safeId}_after.${ext}`;
      zip.file(relPath, afterMatch[2], { base64: true });
      afterScreenshotPath = relPath;
      photoCount++;
    } else if (isIdbImagePointer(afterScreenshotPath)) {
      afterScreenshotPath = '';
    }

    return {
      ...trade,
      screenshotPath,
      afterScreenshotPath,
    };
  });

  // Explicitly strip any accidental local-only API key from settings before exporting
  const safeSettings = { ...data.settings } as Record<string, unknown>;
  delete safeSettings.customGeminiApiKey;

  const payload: JournalDataV9 = {
    version: 9,
    exportedAt: Date.now(),
    accounts: data.accounts,
    capitalTransactions: data.capitalTransactions,
    rules: data.rules,
    strategies: data.strategies,
    tradeTags: data.tradeTags,
    trades: exportedTrades,
    mtmUpdates: data.mtmUpdates,
    partialExits: data.partialExits,
    settings: safeSettings as unknown as JournalDataV9['settings'],
  };

  zip.file('backup.json', JSON.stringify(payload, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  return {
    blob,
    filename: `journal-full-backup-v9-${dateStamp}.zip`,
    tradeCount: exportedTrades.length,
    photoCount,
  };
}

/**
 * Restores a full Journal ZIP backup (web or Android BackupManager.kt).
 * Extracts backup.json, normalizes v9 schema, and re-embeds screenshots/ entries as base64 data URIs.
 */
export async function importFullZipBackup(file: File): Promise<ZipImportResult> {
  const zip = await JSZip.loadAsync(file);

  // Locate backup.json at archive root or nested inside a top-level folder
  let backupEntry = zip.file('backup.json');
  let rootPrefix = '';

  if (!backupEntry) {
    const allEntries = Object.values(zip.files).filter((entry) => !entry.dir);
    const match = allEntries.find((entry) => {
      const lower = entry.name.replace(/\\/g, '/').toLowerCase();
      return lower === 'backup.json' || lower.endsWith('/backup.json');
    });
    if (match) {
      backupEntry = match;
      const slashIdx = match.name.lastIndexOf('/');
      rootPrefix = slashIdx >= 0 ? match.name.slice(0, slashIdx + 1) : '';
    }
  }

  if (!backupEntry) {
    throw new Error('No backup.json found inside this ZIP archive.');
  }

  const jsonText = await backupEntry.async('string');
  const parsed = normalizeBackupData(JSON.parse(jsonText));

  // Build quick lookup maps for case-insensitive and filename-based Android path resolution
  const entryByLowerPath = new Map<string, JSZip.JSZipObject>();
  const entryByBasename = new Map<string, JSZip.JSZipObject>();
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const normalized = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    entryByLowerPath.set(normalized.toLowerCase(), entry);
    const base = normalized.split('/').pop();
    if (base) {
      entryByBasename.set(base.toLowerCase(), entry);
    }
  }

  let photoCount = 0;

  const resolveScreenshot = async (rawPath: string): Promise<string> => {
    const trimmed = (rawPath || '').trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('data:image/')) {
      photoCount++;
      return trimmed;
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }

    const normalized = trimmed.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    const candidates = [
      normalized,
      rootPrefix ? `${rootPrefix}${normalized}` : '',
      normalized.startsWith('screenshots/') ? normalized : `screenshots/${normalized}`,
    ].filter(Boolean);

    let matchedEntry: JSZip.JSZipObject | undefined;
    for (const candidate of candidates) {
      matchedEntry = entryByLowerPath.get(candidate.toLowerCase());
      if (matchedEntry) break;
    }

    if (!matchedEntry) {
      const basename = normalized.split('/').pop();
      if (basename) {
        matchedEntry = entryByBasename.get(basename.toLowerCase());
      }
    }

    if (!matchedEntry) {
      return '';
    }

    const base64 = await matchedEntry.async('base64');
    const mime = extToMime(matchedEntry.name);
    photoCount++;
    return `data:${mime};base64,${base64}`;
  };

  const restoredTrades = await Promise.all(
    parsed.trades.map(async (trade) => ({
      ...trade,
      screenshotPath: await resolveScreenshot(trade.screenshotPath),
      afterScreenshotPath: await resolveScreenshot(trade.afterScreenshotPath),
    }))
  );

  const restoredData: JournalDataV9 = {
    ...parsed,
    trades: restoredTrades,
  };

  return {
    data: restoredData,
    tradeCount: restoredTrades.length,
    photoCount,
  };
}
