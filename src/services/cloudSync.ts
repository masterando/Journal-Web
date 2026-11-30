import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { JournalDataV9 } from '../types/journal';
import { normalizeBackupData } from '../utils/storage';
import { db } from './firebase';

export const MAX_SYNC_PAYLOAD_BYTES = 950 * 1024; // 950 KB UTF-8 limit matching Android CloudSyncManager.kt
export const WEB_DEVICE_NAME = 'Web Desktop';

export interface CloudSyncDocument {
  payloadJson: string;
  updatedAtMillis: number;
  tradeCount: number;
  deviceName: string;
}

export interface CloudBackupPreview {
  payloadJson: string;
  updatedAtMillis: number;
  tradeCount: number;
  deviceName: string;
  parsedData: JournalDataV9;
}

function getSyncDocRef(uid: string) {
  if (!db) {
    throw new Error('Firestore is not configured.');
  }
  return doc(db, 'users', uid, 'sync_state', 'latest');
}

function sanitizeForCloudPayload(data: JournalDataV9): JournalDataV9 {
  // Defensive clone ensuring customGeminiApiKey is NEVER included in synced payloadJson
  const safeSettings = { ...data.settings } as Record<string, unknown>;
  delete safeSettings.customGeminiApiKey;

  return {
    version: 9,
    exportedAt: Date.now(),
    accounts: data.accounts,
    capitalTransactions: data.capitalTransactions,
    rules: data.rules,
    strategies: data.strategies,
    tradeTags: data.tradeTags,
    trades: data.trades,
    mtmUpdates: data.mtmUpdates,
    partialExits: data.partialExits,
    settings: safeSettings as unknown as JournalDataV9['settings'],
  };
}

export function getUtf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).length;
}

export async function uploadCloudSync(
  uid: string,
  data: JournalDataV9
): Promise<{ updatedAtMillis: number; tradeCount: number; byteSize: number }> {
  const sanitized = sanitizeForCloudPayload(data);
  const payloadJson = JSON.stringify(sanitized);
  const byteSize = getUtf8ByteLength(payloadJson);

  if (byteSize > MAX_SYNC_PAYLOAD_BYTES) {
    const kb = (byteSize / 1024).toFixed(1);
    throw new Error(
      `Cloud sync payload (${kb} KB) exceeds the 950 KB limit. Remove large chart screenshots or reduce backup size.`
    );
  }

  const updatedAtMillis = Date.now();
  const tradeCount = sanitized.trades.filter((tr) => !tr.isDummy).length;

  await setDoc(getSyncDocRef(uid), {
    payloadJson,
    updatedAtMillis,
    tradeCount,
    deviceName: WEB_DEVICE_NAME,
    updatedAt: serverTimestamp(),
  });

  return { updatedAtMillis, tradeCount, byteSize };
}

export async function fetchCloudSync(uid: string): Promise<CloudBackupPreview | null> {
  const snap = await getDoc(getSyncDocRef(uid));
  if (!snap.exists()) return null;

  const raw = snap.data() as Partial<CloudSyncDocument> | undefined;
  if (!raw || typeof raw.payloadJson !== 'string' || !raw.payloadJson.trim()) {
    return null;
  }

  const parsedJson = JSON.parse(raw.payloadJson);
  const parsedData = normalizeBackupData(parsedJson);

  return {
    payloadJson: raw.payloadJson,
    updatedAtMillis: Number(raw.updatedAtMillis ?? parsedData.exportedAt ?? Date.now()),
    tradeCount: Number(raw.tradeCount ?? parsedData.trades.filter((tr) => !tr.isDummy).length),
    deviceName: String(raw.deviceName || 'Unknown Device'),
    parsedData,
  };
}
