import { CloudDownload, Smartphone } from 'lucide-react';
import { CloudBackupPreview } from '../services/cloudSync';
import { formatDateTime } from '../utils/format';

interface CloudBackupModalProps {
  backup: CloudBackupPreview | null;
  onRestore: () => void;
  onKeepLocal: () => void;
}

export function CloudBackupModal({
  backup,
  onRestore,
  onKeepLocal,
}: CloudBackupModalProps) {
  if (!backup) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-backup-title"
    >
      <div className="w-full max-w-md rounded-3xl bg-[#141417] border border-white/[0.1] p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1D1D22] text-[#F4F4F5] border border-white/[0.08]">
            <CloudDownload className="h-5 w-5" />
          </div>
          <div>
            <h2 id="cloud-backup-title" className="text-base font-semibold text-[#F4F4F5]">
              Cloud Backup Found
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Synced journal state detected for your Google account.
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-[#09090B] border border-white/[0.06] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-500">Trades in Backup</span>
            <span className="font-num font-semibold text-[#F4F4F5]">{backup.tradeCount}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-500">Last Updated</span>
            <span className="font-num font-medium text-zinc-200">
              {formatDateTime(backup.updatedAtMillis)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-500">Source Device</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Smartphone className="h-3.5 w-3.5 text-zinc-400" />
              {backup.deviceName}
            </span>
          </div>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          Choose <span className="text-[#F4F4F5] font-medium">Restore from Cloud</span> to load this backup onto this browser, or <span className="text-[#F4F4F5] font-medium">Keep Local</span> to continue with your current browser data.
        </p>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onKeepLocal}
            className="flex-1 py-3 rounded-2xl bg-[#1D1D22] text-xs font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            Keep Local
          </button>
          <button
            type="button"
            onClick={onRestore}
            className="flex-1 py-3 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white transition-colors cursor-pointer"
          >
            Restore from Cloud
          </button>
        </div>
      </div>
    </div>
  );
}
