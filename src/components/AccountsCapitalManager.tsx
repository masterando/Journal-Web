import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  Account,
  CapitalTransaction,
  CapitalTxType,
  JournalDataV9,
} from '../types/journal';
import { getAccountBalance } from '../utils/calculations';
import { formatDateTime, formatMoney } from '../utils/format';
import { uid } from '../utils/storage';
import { EmptyStateCandles } from './EmptyStateCandles';
import { ObsidianSelect } from './ObsidianSelect';

interface AccountsCapitalManagerProps {
  data: JournalDataV9;
  privacyMode: boolean;
  mode: 'modal' | 'fullscreen';
  onClose?: () => void;
  onUpdateData: (updater: (prev: JournalDataV9) => JournalDataV9) => void;
}

export function AccountsCapitalManager({
  data,
  privacyMode,
  mode,
  onClose,
  onUpdateData,
}: AccountsCapitalManagerProps) {
  const [selectedId, setSelectedId] = useState<string>(data.accounts[0]?.id ?? '');
  const [showNewForm, setShowNewForm] = useState(false);
  const [newAccName, setNewAccName] = useState('');
  const [newAccStart, setNewAccStart] = useState('10000');

  const [txType, setTxType] = useState<CapitalTxType>('DEPOSIT');
  const [txAmount, setTxAmount] = useState('');
  const [txNote, setTxNote] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null);
  const [editingStart, setEditingStart] = useState(false);
  const [startDraft, setStartDraft] = useState('');

  const [editNameTarget, setEditNameTarget] = useState<Account | null>(null);
  const [editNameDraft, setEditNameDraft] = useState('');

  const [transferOpen, setTransferOpen] = useState(false);
  const [transferFromId, setTransferFromId] = useState('');
  const [transferToId, setTransferToId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');

  const activeAccount = useMemo(
    () => data.accounts.find((a) => a.id === selectedId) ?? data.accounts[0] ?? null,
    [data.accounts, selectedId]
  );

  const accountBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of data.accounts) {
      map.set(
        acc.id,
        getAccountBalance(acc, data.capitalTransactions, data.trades, data.partialExits)
      );
    }
    return map;
  }, [data.accounts, data.capitalTransactions, data.trades, data.partialExits]);

  const accountBalance = activeAccount ? accountBalances.get(activeAccount.id) ?? 0 : 0;

  useEffect(() => {
    if (!editNameTarget && !transferOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editNameTarget) setEditNameTarget(null);
        if (transferOpen) setTransferOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editNameTarget, transferOpen]);

  const accountTxs = useMemo(() => {
    if (!activeAccount) return [];
    return data.capitalTransactions
      .filter((tx) => tx.accountId === activeAccount.id)
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [activeAccount, data.capitalTransactions]);

  const netCapital = useMemo(
    () => accountTxs.reduce((s, tx) => s + (tx.type === 'DEPOSIT' ? tx.amount : -tx.amount), 0),
    [accountTxs]
  );

  const realizedPnl = useMemo(() => {
    if (!activeAccount) return 0;
    const accTrades = data.trades.filter((t) => t.accountId === activeAccount.id && !t.isDummy);
    const closed = accTrades.filter((t) => t.status !== 'RUN').reduce((s, t) => s + t.pnlDollar, 0);
    const runningIds = new Set(accTrades.filter((t) => t.status === 'RUN').map((t) => t.id));
    const partials = data.partialExits
      .filter((p) => runningIds.has(p.tradeId))
      .reduce((s, p) => s + p.realizedPnlDollar, 0);
    return closed + partials;
  }, [activeAccount, data.trades, data.partialExits]);

  const handleCreateAccount = () => {
    const trimmed = newAccName.trim();
    const startVal = Number(newAccStart);
    if (!trimmed || !Number.isFinite(startVal) || startVal < 0) return;
    const newAcc: Account = {
      id: uid('acc'),
      name: trimmed,
      startingBalance: startVal,
      createdAt: Date.now(),
    };
    onUpdateData((prev) => ({
      ...prev,
      accounts: [...prev.accounts, newAcc],
    }));
    setSelectedId(newAcc.id);
    setNewAccName('');
    setNewAccStart('10000');
    setShowNewForm(false);
  };

  const handleAddTransaction = () => {
    if (!activeAccount) return;
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const newTx: CapitalTransaction = {
      id: uid('cap'),
      accountId: activeAccount.id,
      type: txType,
      amount: amt,
      note: txNote.trim(),
      timestamp: Date.now(),
    };
    onUpdateData((prev) => ({
      ...prev,
      capitalTransactions: [newTx, ...prev.capitalTransactions],
    }));
    setTxAmount('');
    setTxNote('');
  };

  const handleDeleteTx = (txId: string) => {
    onUpdateData((prev) => ({
      ...prev,
      capitalTransactions: prev.capitalTransactions.filter((t) => t.id !== txId),
    }));
  };

  const handleConfirmDeleteAccount = () => {
    if (!deleteTarget || data.accounts.length <= 1) return;
    const remaining = data.accounts.filter((a) => a.id !== deleteTarget.id);
    const fallbackId = remaining[0].id;
    onUpdateData((prev) => ({
      ...prev,
      accounts: remaining,
      capitalTransactions: prev.capitalTransactions.filter((c) => c.accountId !== deleteTarget.id),
      trades: prev.trades.map((tr) =>
        tr.accountId === deleteTarget.id ? { ...tr, accountId: fallbackId } : tr
      ),
    }));
    setSelectedId(fallbackId);
    setDeleteTarget(null);
  };

  const handleSaveStartingBalance = () => {
    if (!activeAccount) return;
    const val = Number(startDraft);
    if (!Number.isFinite(val) || val < 0) return;
    onUpdateData((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === activeAccount.id ? { ...a, startingBalance: val } : a
      ),
    }));
    setEditingStart(false);
  };

  const openEditNameModal = (acc: Account) => {
    setEditNameTarget(acc);
    setEditNameDraft(acc.name);
  };

  const editNameTrimmed = editNameDraft.trim();
  const editNameDuplicate = Boolean(
    editNameTarget &&
      editNameTrimmed &&
      data.accounts.some(
        (a) =>
          a.id !== editNameTarget.id &&
          a.name.trim().toLowerCase() === editNameTrimmed.toLowerCase()
      )
  );
  const editNameError = !editNameTarget
    ? null
    : !editNameTrimmed
    ? 'Account name cannot be empty.'
    : editNameDuplicate
    ? 'An account with this name already exists.'
    : null;

  const handleSaveAccountName = () => {
    if (!editNameTarget || editNameError) return;
    onUpdateData((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === editNameTarget.id ? { ...a, name: editNameTrimmed } : a
      ),
    }));
    setEditNameTarget(null);
    setEditNameDraft('');
  };

  const openTransferModal = () => {
    if (data.accounts.length < 2) return;
    const fromId = activeAccount?.id ?? data.accounts[0]?.id ?? '';
    const toId = data.accounts.find((a) => a.id !== fromId)?.id ?? '';
    setTransferFromId(fromId);
    setTransferToId(toId);
    setTransferAmount('');
    setTransferNote('');
    setTransferOpen(true);
  };

  const handleTransferFromChange = (nextFromId: string) => {
    setTransferFromId(nextFromId);
    if (nextFromId === transferToId) {
      const fallbackTo = data.accounts.find((a) => a.id !== nextFromId)?.id ?? '';
      setTransferToId(fallbackTo);
    }
  };

  const fromAccount = data.accounts.find((a) => a.id === transferFromId) ?? null;
  const toAccount = data.accounts.find((a) => a.id === transferToId && a.id !== transferFromId) ?? null;
  const fromAccountBalance = fromAccount ? accountBalances.get(fromAccount.id) ?? 0 : 0;

  const parsedTransferAmount = useMemo(() => {
    const trimmed = transferAmount.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  }, [transferAmount]);

  const transferAmountError =
    parsedTransferAmount === null
      ? null
      : parsedTransferAmount <= 0
      ? 'Enter an amount greater than 0.'
      : parsedTransferAmount > fromAccountBalance
      ? `Exceeds available balance (${formatMoney(
          fromAccountBalance,
          data.settings.displayCurrency,
          privacyMode
        )}).`
      : null;

  const canSubmitTransfer = Boolean(
    fromAccount &&
      toAccount &&
      fromAccount.id !== toAccount.id &&
      parsedTransferAmount !== null &&
      parsedTransferAmount > 0 &&
      parsedTransferAmount <= fromAccountBalance
  );

  const handleConfirmTransfer = () => {
    if (!canSubmitTransfer || !fromAccount || !toAccount || parsedTransferAmount === null) return;
    const now = Date.now();
    const userNote = transferNote.trim();
    const fromTx: CapitalTransaction = {
      id: uid('cap'),
      accountId: fromAccount.id,
      type: 'WITHDRAWAL',
      amount: parsedTransferAmount,
      note: userNote
        ? `Transfer to ${toAccount.name} — ${userNote}`
        : `Transfer to ${toAccount.name}`,
      timestamp: now,
    };
    const toTx: CapitalTransaction = {
      id: uid('cap'),
      accountId: toAccount.id,
      type: 'DEPOSIT',
      amount: parsedTransferAmount,
      note: userNote
        ? `Transfer from ${fromAccount.name} — ${userNote}`
        : `Transfer from ${fromAccount.name}`,
      timestamp: now,
    };
    onUpdateData((prev) => ({
      ...prev,
      capitalTransactions: [fromTx, toTx, ...prev.capitalTransactions],
    }));
    setTransferOpen(false);
    setTransferAmount('');
    setTransferNote('');
  };

  const deleteConfirmModal = deleteTarget && (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-3xl bg-[#141417] border border-white/[0.1] p-6 space-y-4">
        <h3 className="text-base font-semibold text-[#F4F4F5]">Delete Account?</h3>
        <p className="text-xs text-zinc-400 leading-relaxed">
          Delete <span className="text-[#F4F4F5] font-medium">{deleteTarget.name}</span> and its capital transactions? Any linked trades will be reassigned to your remaining primary account.
        </p>
        <div className="flex items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="flex-1 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmDeleteAccount}
            className="flex-1 py-2.5 rounded-2xl bg-rose-500 text-white text-xs font-semibold hover:bg-rose-600 cursor-pointer"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );

  const editNameModal = editNameTarget && (
    <div
      onClick={() => setEditNameTarget(null)}
      role="dialog"
      aria-modal="true"
      aria-label={`Edit account name for ${editNameTarget.name}`}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-[#0B0B0E] border border-white/[0.08] rounded-3xl shadow-2xl shadow-black/80 p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#F4F4F5]">Edit Account Name</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Update the label without affecting balance or history.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditNameTarget(null)}
            aria-label="Close"
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div>
          <label htmlFor="edit-account-name-input" className="block text-xs text-zinc-400 mb-1.5">
            Account Name
          </label>
          <input
            id="edit-account-name-input"
            type="text"
            autoFocus
            value={editNameDraft}
            onChange={(e) => setEditNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !editNameError) {
                e.preventDefault();
                handleSaveAccountName();
              }
            }}
            placeholder="e.g. Main Account"
            className="w-full px-3.5 py-2.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
          />
          {editNameError && (
            <p className="text-[11px] text-rose-400 mt-1.5">{editNameError}</p>
          )}
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setEditNameTarget(null)}
            className="flex-1 py-2.5 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={Boolean(editNameError)}
            onClick={handleSaveAccountName}
            className="flex-1 py-2.5 rounded-full bg-[#F4F4F5] hover:bg-white text-[#09090B] text-xs font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );

  const transferModal = transferOpen && data.accounts.length >= 2 && (
    <div
      onClick={() => setTransferOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Transfer between accounts"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] rounded-3xl bg-[#0B0B0E] border border-white/[0.08] shadow-2xl shadow-black/80 p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[#F4F4F5]">Transfer Capital</h3>
          <button
            type="button"
            onClick={() => setTransferOpen(false)}
            aria-label="Close"
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          {/* Row 1: From & To Side-by-Side */}
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs text-zinc-400 mb-1.5">From Account</label>
              <ObsidianSelect
                value={transferFromId}
                onChange={handleTransferFromChange}
                ariaLabel="From Account"
                fullWidth
                triggerClassName="bg-[#121216] border-white/[0.08] h-10 text-xs sm:text-sm text-[#F4F4F5]"
                options={data.accounts.map((acc) => ({
                  value: acc.id,
                  label: `${acc.name} (${formatMoney(
                    accountBalances.get(acc.id) ?? 0,
                    data.settings.displayCurrency,
                    privacyMode
                  )})`,
                }))}
              />
            </div>

            <div className="min-w-0">
              <label className="block text-xs text-zinc-400 mb-1.5">To Account</label>
              <ObsidianSelect
                value={transferToId}
                onChange={setTransferToId}
                ariaLabel="To Account"
                fullWidth
                align="right"
                triggerClassName="bg-[#121216] border-white/[0.08] h-10 text-xs sm:text-sm text-[#F4F4F5]"
                options={data.accounts
                  .filter((acc) => acc.id !== transferFromId)
                  .map((acc) => ({
                    value: acc.id,
                    label: `${acc.name} (${formatMoney(
                      accountBalances.get(acc.id) ?? 0,
                      data.settings.displayCurrency,
                      privacyMode
                    )})`,
                  }))}
              />
            </div>
          </div>

          {/* Row 2: Half-Width Amount */}
          <div className="w-1/2 pr-1.5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label htmlFor="transfer-amount-input" className="text-xs text-zinc-400 shrink-0">
                Amount ($)
              </label>
              <span className="font-num text-[11px] text-zinc-500 truncate">
                Avail:{' '}
                {formatMoney(
                  fromAccountBalance,
                  data.settings.displayCurrency,
                  privacyMode
                )}
              </span>
            </div>
            <input
              id="transfer-amount-input"
              type="number"
              step="any"
              min="0"
              inputMode="decimal"
              autoFocus
              value={transferAmount}
              onChange={(e) => setTransferAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canSubmitTransfer) {
                  e.preventDefault();
                  handleConfirmTransfer();
                }
              }}
              placeholder="500"
              className="font-num w-full h-10 px-3.5 text-sm bg-[#121216] border border-white/[0.08] rounded-xl text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
            />
            {transferAmountError && (
              <p className="text-[11px] text-rose-400 mt-1.5">{transferAmountError}</p>
            )}
          </div>

          {/* Row 3: 2-Row Note */}
          <div>
            <label htmlFor="transfer-note-input" className="block text-xs text-zinc-400 mb-1.5">
              Note (optional)
            </label>
            <textarea
              id="transfer-note-input"
              rows={2}
              value={transferNote}
              onChange={(e) => setTransferNote(e.target.value)}
              placeholder="e.g. Rebalance margin"
              className="w-full resize-none bg-[#121216] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm text-[#F4F4F5] placeholder:text-zinc-600 focus:outline-none focus:border-white/25 transition-colors"
            />
          </div>
        </div>

        {/* Footer Buttons: Compact & Bottom-Right */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => setTransferOpen(false)}
            className="px-4 py-2 rounded-full bg-[#16161B] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmitTransfer}
            onClick={handleConfirmTransfer}
            className="px-5 py-2 rounded-full bg-[#F4F4F5] hover:bg-white text-[#09090B] text-xs font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            Transfer
          </button>
        </div>
      </div>
    </div>
  );

  if (mode === 'fullscreen') {
    return (
      <>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Left Column: Account Switcher, Account Overview & Capital Flow */}
          <div className="lg:col-span-7 space-y-8">
            {/* Account selector strip */}
            <div className="flex flex-wrap items-center gap-2.5">
              {data.accounts.map((acc) => {
                const isSelected = activeAccount?.id === acc.id && !showNewForm;
                return (
                  <div
                    key={acc.id}
                    className={`inline-flex items-center rounded-2xl transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#F4F4F5] text-[#09090B]'
                        : 'bg-[#16161B] border border-white/[0.12] text-zinc-300 hover:border-white/[0.22]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(acc.id);
                        setShowNewForm(false);
                        setEditingStart(false);
                      }}
                      className={`pl-4 pr-2 py-2.5 text-sm transition-colors cursor-pointer ${
                        isSelected
                          ? 'text-[#09090B] font-semibold'
                          : 'text-zinc-300 hover:text-[#F4F4F5] font-medium'
                      }`}
                    >
                      {acc.name}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditNameModal(acc);
                      }}
                      title={`Edit ${acc.name}`}
                      aria-label={`Edit account name ${acc.name}`}
                      className={`mr-2 p-1.5 rounded-xl transition-colors cursor-pointer ${
                        isSelected
                          ? 'text-zinc-600 hover:text-[#09090B] hover:bg-black/[0.08]'
                          : 'text-zinc-500 hover:text-[#F4F4F5] hover:bg-white/[0.08]'
                      }`}
                    >
                      <MoreVertical className="h-[13px] w-[13px]" />
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showNewForm
                    ? 'bg-[#F4F4F5] text-[#09090B] font-semibold'
                    : 'bg-[#16161B] border border-white/[0.12] text-zinc-200 hover:text-white hover:border-white/[0.22]'
                }`}
              >
                <Plus className="h-4 w-4" />
                New Account
              </button>
            </div>

            {/* Borderless inline Create Account form */}
            {showNewForm && (
              <div className="pb-8 border-b border-white/[0.08] space-y-5">
                <div className="text-base font-semibold text-[#F4F4F5]">Create New Account</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                      Account Name
                    </label>
                    <input
                      type="text"
                      value={newAccName}
                      onChange={(e) => setNewAccName(e.target.value)}
                      placeholder="e.g. Prop Firm 25K"
                      className="w-full h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] text-base font-semibold text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                      Starting Balance (USD)
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={newAccStart}
                      onChange={(e) => setNewAccStart(e.target.value)}
                      placeholder="10000"
                      className="w-full h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-base font-semibold text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="px-5 py-2.5 rounded-2xl bg-[#16161B] border border-white/[0.12] text-sm font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateAccount}
                    className="px-6 py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer"
                  >
                    Create Account
                  </button>
                </div>
              </div>
            )}

            {/* Selected Account Balance & Capital Flow */}
            {activeAccount && (
              <>
                <div className="pb-8 border-b border-white/[0.08]">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-zinc-400">{activeAccount.name}</div>
                      <div className="font-num text-3xl sm:text-4xl font-bold text-[#F4F4F5] mt-1.5">
                        {formatMoney(accountBalance, data.settings.displayCurrency, privacyMode)}
                      </div>
                    </div>
                    {data.accounts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(activeAccount)}
                        className="p-2.5 rounded-2xl bg-[#16161B] border border-white/[0.1] text-zinc-400 hover:text-rose-400 hover:border-rose-500/30 transition-colors cursor-pointer"
                        title="Delete Account"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-6 mt-6">
                    <div>
                      <div className="text-xs font-medium text-zinc-500">Starting Capital</div>
                      {editingStart ? (
                        <div className="flex items-center gap-2 mt-1.5">
                          <input
                            type="number"
                            step="any"
                            value={startDraft}
                            onChange={(e) => setStartDraft(e.target.value)}
                            className="w-28 h-9 px-3 rounded-xl bg-[#16161B] border border-white/[0.15] font-num text-sm font-semibold text-[#F4F4F5] focus:outline-none focus:border-white/40"
                          />
                          <button
                            type="button"
                            onClick={handleSaveStartingBalance}
                            className="h-9 px-3 rounded-xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setStartDraft(String(activeAccount.startingBalance));
                            setEditingStart(true);
                          }}
                          className="font-num text-base font-semibold text-zinc-200 hover:text-white mt-1 cursor-pointer text-left underline decoration-white/15 underline-offset-4 hover:decoration-white/50 transition-colors"
                          title="Click to edit starting capital"
                        >
                          {formatMoney(activeAccount.startingBalance, data.settings.displayCurrency, privacyMode)}
                        </button>
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-medium text-zinc-500">Net Capital</div>
                      <div
                        className={`font-num text-base font-semibold mt-1 ${
                          netCapital > 0 ? 'text-emerald-400' : netCapital < 0 ? 'text-rose-400' : 'text-zinc-300'
                        }`}
                      >
                        {formatMoney(netCapital, data.settings.displayCurrency, privacyMode, { signed: true })}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-zinc-500">Realized PnL</div>
                      <div
                        className={`font-num text-base font-semibold mt-1 ${
                          realizedPnl > 0 ? 'text-emerald-400' : realizedPnl < 0 ? 'text-rose-400' : 'text-zinc-300'
                        }`}
                      >
                        {formatMoney(realizedPnl, data.settings.displayCurrency, privacyMode, { signed: true })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Deposit / Withdrawal Controls */}
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-[#F4F4F5]">Capital Flow</h2>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Log deposits or profit withdrawals for {activeAccount.name}.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="inline-flex rounded-2xl bg-[#16161B] border border-white/[0.1] p-1">
                        <button
                          type="button"
                          onClick={() => setTxType('DEPOSIT')}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                            txType === 'DEPOSIT'
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Deposit
                        </button>
                        <button
                          type="button"
                          onClick={() => setTxType('WITHDRAWAL')}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                            txType === 'WITHDRAWAL'
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Withdrawal
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={data.accounts.length < 2}
                        onClick={openTransferModal}
                        title={
                          data.accounts.length < 2
                            ? 'Add another account to transfer'
                            : 'Transfer between accounts'
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#16161B] border border-white/[0.1] text-xs font-semibold text-zinc-200 hover:text-white hover:border-white/[0.22] transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                        Transfer
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                        Amount (USD)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={txAmount}
                        onChange={(e) => setTxAmount(e.target.value)}
                        placeholder="500"
                        className="w-full h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] font-num text-base font-semibold text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-zinc-300 mb-2.5">
                        Note
                      </label>
                      <input
                        type="text"
                        value={txNote}
                        onChange={(e) => setTxNote(e.target.value)}
                        placeholder="e.g. Monthly Profit Payout"
                        className="w-full h-12 px-4 rounded-2xl bg-[#16161B] border border-white/[0.12] text-base font-medium text-[#F4F4F5] placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleAddTransaction}
                      className="px-8 py-3.5 min-w-[200px] rounded-2xl bg-[#F4F4F5] text-[#09090B] text-sm font-semibold hover:bg-white transition-colors cursor-pointer"
                    >
                      Record {txType === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Column: Capital Transaction History */}
          <div className="lg:col-span-5 lg:border-l lg:border-white/[0.08] lg:pl-10">
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 className="text-base font-semibold text-[#F4F4F5]">Transaction History</h2>
              <span className="font-num text-xs text-zinc-500">
                {accountTxs.length} {accountTxs.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            {accountTxs.length === 0 ? (
              <div className="rounded-2xl bg-[#121217] border border-white/[0.08] py-10 px-4">
                <EmptyStateCandles
                  compact
                  title="No Transactions Found"
                  subtitle="No deposits or withdrawals recorded for this account yet."
                />
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08] border-t border-white/[0.08]">
                {accountTxs.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 py-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          tx.type === 'DEPOSIT'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {tx.type === 'DEPOSIT' ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#F4F4F5] truncate">
                          {tx.note || (tx.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal')}
                        </div>
                        <div className="text-xs text-zinc-500 mt-0.5">{formatDateTime(tx.timestamp)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-num text-sm font-semibold ${
                          tx.type === 'DEPOSIT' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatMoney(
                          tx.type === 'DEPOSIT' ? tx.amount : -tx.amount,
                          data.settings.displayCurrency,
                          privacyMode,
                          { signed: true }
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteTx(tx.id)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        aria-label="Delete transaction"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        {deleteConfirmModal}
        {editNameModal}
        {transferModal}
      </>
    );
  }

  const content = (
    <div className="space-y-5">
      {/* Account selector strip with + New pill beside the last account */}
      <div className="flex flex-wrap items-center gap-2">
        {data.accounts.map((acc) => {
          const isSelected = activeAccount?.id === acc.id && !showNewForm;
          return (
            <div
              key={acc.id}
              className={`inline-flex items-center rounded-full transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'bg-[#F4F4F5] text-[#09090B]'
                  : 'bg-[#1D1D22] text-zinc-300'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedId(acc.id);
                  setShowNewForm(false);
                  setEditingStart(false);
                }}
                className={`pl-3.5 pr-1.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  isSelected
                    ? 'text-[#09090B]'
                    : 'text-zinc-300 hover:text-[#F4F4F5]'
                }`}
              >
                {acc.name}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openEditNameModal(acc);
                }}
                title={`Edit ${acc.name}`}
                aria-label={`Edit account name ${acc.name}`}
                className={`mr-1.5 p-1 rounded-full transition-colors cursor-pointer ${
                  isSelected
                    ? 'text-zinc-600 hover:text-[#09090B] hover:bg-black/[0.08]'
                    : 'text-zinc-500 hover:text-[#F4F4F5] hover:bg-white/[0.08]'
                }`}
              >
                <MoreVertical className="h-[13px] w-[13px]" />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => setShowNewForm((v) => !v)}
          className={`inline-flex items-center gap-1 px-3.5 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            showNewForm
              ? 'bg-[#F4F4F5] text-[#09090B]'
              : 'bg-[#1D1D22] text-[#F4F4F5] border border-white/10 hover:bg-[#25252C]'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          New
        </button>
      </div>

      {/* Create New Account inline card */}
      {showNewForm && (
        <div className="rounded-2xl bg-[#1D1D22]/70 border border-white/[0.08] p-4 space-y-4">
          <div className="text-sm font-semibold text-[#F4F4F5]">Create New Account</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Account Name</label>
              <input
                type="text"
                value={newAccName}
                onChange={(e) => setNewAccName(e.target.value)}
                placeholder="e.g. Prop Firm 25K"
                className="obsidian-input w-full px-3.5 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1.5">Starting Balance (USD)</label>
              <input
                type="number"
                step="any"
                value={newAccStart}
                onChange={(e) => setNewAccStart(e.target.value)}
                placeholder="10000"
                className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-4 py-2 rounded-xl bg-[#1D1D22] text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCreateAccount}
              className="px-4 py-2 rounded-xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      )}

      {/* Selected Account Details */}
      {activeAccount && (
        <>
          <div className="rounded-3xl bg-[#141417] border border-white/[0.08] p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-zinc-400">{activeAccount.name}</span>
                  <button
                    type="button"
                    onClick={() => openEditNameModal(activeAccount)}
                    title="Edit account name"
                    aria-label={`Edit account name ${activeAccount.name}`}
                    className="p-1 rounded-lg text-zinc-500 hover:text-[#F4F4F5] hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
                <div className="font-num text-2xl sm:text-3xl font-bold text-[#F4F4F5] mt-1">
                  {formatMoney(accountBalance, data.settings.displayCurrency, privacyMode)}
                </div>
              </div>
              {data.accounts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeAccount)}
                  className="p-2 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  title="Delete Account"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t border-white/[0.06]">
              <div>
                <div className="text-[11px] text-zinc-500">Starting</div>
                {editingStart ? (
                  <div className="flex items-center gap-1 mt-1">
                    <input
                      type="number"
                      step="any"
                      value={startDraft}
                      onChange={(e) => setStartDraft(e.target.value)}
                      className="obsidian-input font-num w-24 px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleSaveStartingBalance}
                      className="px-2 py-1 rounded-lg bg-[#F4F4F5] text-[#09090B] text-[11px] font-semibold cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDraft(String(activeAccount.startingBalance));
                      setEditingStart(true);
                    }}
                    className="font-num text-sm font-semibold text-zinc-200 hover:text-white mt-0.5 cursor-pointer text-left"
                    title="Click to edit starting balance"
                  >
                    {formatMoney(activeAccount.startingBalance, data.settings.displayCurrency, privacyMode)}
                  </button>
                )}
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Net Capital</div>
                <div
                  className={`font-num text-sm font-semibold mt-0.5 ${
                    netCapital > 0 ? 'text-emerald-400' : netCapital < 0 ? 'text-rose-400' : 'text-zinc-300'
                  }`}
                >
                  {formatMoney(netCapital, data.settings.displayCurrency, privacyMode, { signed: true })}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-zinc-500">Realized PnL</div>
                <div
                  className={`font-num text-sm font-semibold mt-0.5 ${
                    realizedPnl > 0 ? 'text-emerald-400' : realizedPnl < 0 ? 'text-rose-400' : 'text-zinc-300'
                  }`}
                >
                  {formatMoney(realizedPnl, data.settings.displayCurrency, privacyMode, { signed: true })}
                </div>
              </div>
            </div>
          </div>

          {/* Deposit / Withdrawal Form */}
          <div className="rounded-3xl bg-[#141417] border border-white/[0.08] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-sm font-semibold text-[#F4F4F5]">Capital Flow</span>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex rounded-full bg-[#1D1D22] p-1">
                  <button
                    type="button"
                    onClick={() => setTxType('DEPOSIT')}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      txType === 'DEPOSIT' ? 'bg-emerald-500/20 text-emerald-400' : 'text-zinc-400'
                    }`}
                  >
                    Deposit
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxType('WITHDRAWAL')}
                    className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                      txType === 'WITHDRAWAL' ? 'bg-rose-500/20 text-rose-400' : 'text-zinc-400'
                    }`}
                  >
                    Withdrawal
                  </button>
                </div>
                <button
                  type="button"
                  disabled={data.accounts.length < 2}
                  onClick={openTransferModal}
                  title={
                    data.accounts.length < 2
                      ? 'Add another account to transfer'
                      : 'Transfer between accounts'
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#1D1D22] border border-white/[0.08] text-xs font-medium text-zinc-200 hover:text-white hover:bg-[#25252C] transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  Transfer
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Amount (USD)</label>
                <input
                  type="number"
                  step="any"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  placeholder="500"
                  className="obsidian-input font-num w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1.5">Note</label>
                <input
                  type="text"
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder="e.g. Monthly Profit Payout"
                  className="obsidian-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddTransaction}
              className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white transition-colors cursor-pointer"
            >
              Record {txType === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}
            </button>
          </div>

          {/* Capital History */}
          <div className="rounded-3xl bg-[#141417] border border-white/[0.08] p-5">
            <div className="text-sm font-semibold text-[#F4F4F5] mb-3">Transaction History</div>
            {accountTxs.length === 0 ? (
              <div className="rounded-2xl bg-[#0D0D11] border border-white/[0.06] py-5 px-4">
                <EmptyStateCandles
                  compact
                  title="No Transactions Found"
                  subtitle="No deposits or withdrawals recorded yet."
                />
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {accountTxs.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                          tx.type === 'DEPOSIT'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {tx.type === 'DEPOSIT' ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#F4F4F5] truncate">
                          {tx.note || (tx.type === 'DEPOSIT' ? 'Deposit' : 'Withdrawal')}
                        </div>
                        <div className="text-[11px] text-zinc-500">{formatDateTime(tx.timestamp)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-num text-sm font-semibold ${
                          tx.type === 'DEPOSIT' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {formatMoney(
                          tx.type === 'DEPOSIT' ? tx.amount : -tx.amount,
                          data.settings.displayCurrency,
                          privacyMode,
                          { signed: true }
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteTx(tx.id)}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        aria-label="Delete transaction"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {deleteConfirmModal}
      {editNameModal}
      {transferModal}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl max-h-[88vh] overflow-y-auto obsidian-scroll rounded-3xl bg-[#09090B] border border-white/[0.1] p-5 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#1D1D22] text-[#F4F4F5]">
              <Wallet className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold text-[#F4F4F5]">Accounts &amp; Capital</h2>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-[#1D1D22] text-zinc-400 hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {content}
      </div>
    </div>
  );
}
