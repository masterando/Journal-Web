import { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, Trash2, Wallet, X } from 'lucide-react';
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

  const activeAccount = useMemo(
    () => data.accounts.find((a) => a.id === selectedId) ?? data.accounts[0] ?? null,
    [data.accounts, selectedId]
  );

  const accountBalance = useMemo(() => {
    if (!activeAccount) return 0;
    return getAccountBalance(activeAccount, data.capitalTransactions, data.trades, data.partialExits);
  }, [activeAccount, data]);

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
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(acc.id);
                      setShowNewForm(false);
                      setEditingStart(false);
                    }}
                    className={`px-4 py-2.5 rounded-2xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'bg-[#F4F4F5] text-[#09090B] font-semibold'
                        : 'bg-[#16161B] border border-white/[0.12] text-zinc-300 hover:text-[#F4F4F5] hover:border-white/[0.22]'
                    }`}
                  >
                    {acc.name}
                  </button>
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
            <button
              key={acc.id}
              type="button"
              onClick={() => {
                setSelectedId(acc.id);
                setShowNewForm(false);
                setEditingStart(false);
              }}
              className={`px-3.5 py-2 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isSelected
                  ? 'bg-[#F4F4F5] text-[#09090B]'
                  : 'bg-[#1D1D22] text-zinc-300 hover:text-[#F4F4F5]'
              }`}
            >
              {acc.name}
            </button>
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
                <div className="text-xs text-zinc-400">{activeAccount.name}</div>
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
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#F4F4F5]">Capital Flow</span>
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
