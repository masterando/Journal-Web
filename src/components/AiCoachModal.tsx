import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Image as ImageIcon, RefreshCw, Sparkles, X } from 'lucide-react';
import { obsidianEase } from './MotionPrimitives';

interface AiCoachModalProps {
  isOpen: boolean;
  title: React.ReactNode;
  subtitle: string;
  styleLabel: string;
  attachedChartsCount?: number;
  onRunAnalysis: () => Promise<{ text: string; modelUsed: string }>;
  onClose: () => void;
}

/**
 * Safely renders inline **bold** and *italic* markdown into React nodes (no dangerouslySetInnerHTML).
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b_${keyIdx++}`} className="font-semibold text-[#F4F4F5]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={`i_${keyIdx++}`} className="italic text-zinc-200">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
}

function SafeMarkdownContent({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: React.ReactNode[] = [];
  let listKey = 0;

  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`ul_${listKey++}`} className="space-y-2 pl-4 list-disc marker:text-zinc-500">
          {listItems}
        </ul>
      );
      listItems = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      return;
    }

    if (line.startsWith('### ')) {
      flushList();
      elements.push(
        <h3 key={`h3_${idx}`} className="text-sm font-semibold text-[#F4F4F5] pt-3 first:pt-0">
          {renderInlineMarkdown(line.slice(4))}
        </h3>
      );
      return;
    }

    if (line.startsWith('## ')) {
      flushList();
      elements.push(
        <h2 key={`h2_${idx}`} className="text-base font-bold text-[#F4F4F5] pt-3 first:pt-0">
          {renderInlineMarkdown(line.slice(3))}
        </h2>
      );
      return;
    }

    if (line.startsWith('# ')) {
      flushList();
      elements.push(
        <h2 key={`h1_${idx}`} className="text-base font-bold text-[#F4F4F5] pt-3 first:pt-0">
          {renderInlineMarkdown(line.slice(2))}
        </h2>
      );
      return;
    }

    if (/^[-*•]\s+/.test(line)) {
      listItems.push(
        <li key={`li_${idx}`} className="text-sm text-zinc-300 leading-relaxed">
          {renderInlineMarkdown(line.replace(/^[-*•]\s+/, ''))}
        </li>
      );
      return;
    }

    if (/^\d+\.\s+/.test(line)) {
      flushList();
      const numMatch = line.match(/^(\d+\.)\s+(.*)$/);
      elements.push(
        <div key={`ol_${idx}`} className="flex gap-2.5 text-sm text-zinc-300 leading-relaxed">
          <span className="font-num font-semibold text-zinc-400 shrink-0">
            {numMatch?.[1]}
          </span>
          <div>{renderInlineMarkdown(numMatch?.[2] ?? line)}</div>
        </div>
      );
      return;
    }

    flushList();
    elements.push(
      <p key={`p_${idx}`} className="text-sm text-zinc-300 leading-relaxed">
        {renderInlineMarkdown(line)}
      </p>
    );
  });

  flushList();

  return <div className="space-y-3">{elements}</div>;
}

export function AiCoachModal({
  isOpen,
  title,
  subtitle,
  styleLabel,
  attachedChartsCount = 0,
  onRunAnalysis,
  onClose,
}: AiCoachModalProps) {
  const [loading, setLoading] = useState(false);
  const [resultText, setResultText] = useState('');
  const [modelUsed, setModelUsed] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const run = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    setCopied(false);
    try {
      const res = await onRunAnalysis();
      setResultText(res.text);
      setModelUsed(res.modelUsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate AI analysis.');
    } finally {
      setLoading(false);
    }
  }, [onRunAnalysis]);

  useEffect(() => {
    if (isOpen) {
      setResultText('');
      setModelUsed('');
      setErrorMsg('');
      run();
    }
  }, [isOpen, run]);

  if (!isOpen) return null;

  const handleCopy = async () => {
    if (!resultText) return;
    try {
      await navigator.clipboard.writeText(resultText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#09090B]/95 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-coach-modal-title"
    >
      {/* Top Bar */}
      <div className="border-b border-white/[0.08] bg-[#09090B]/90 px-4 sm:px-6 py-4">
        <div className="mx-auto max-w-3xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#F4F4F5] text-[#09090B]">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2
                id="ai-coach-modal-title"
                className="text-base font-semibold text-[#F4F4F5] flex items-center gap-1.5 min-w-0 truncate"
              >
                {title}
              </h2>
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="truncate">{subtitle}</span>
                <span className="text-zinc-600">·</span>
                <span className="font-num uppercase text-[11px]">{styleLabel}</span>
                {attachedChartsCount > 0 && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <ImageIcon className="h-3 w-3" />
                      {attachedChartsCount} {attachedChartsCount === 1 ? 'chart' : 'charts'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-full bg-[#1D1D22] text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
            aria-label="Close AI Coach"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto obsidian-scroll px-4 sm:px-6 py-6">
        <div className="mx-auto max-w-3xl">
          <AnimatePresence mode="wait">
            {loading ? (
              <motion.div
                key="ai-coach-loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="bento-card p-6 space-y-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-zinc-300">
                    <Sparkles className="h-3.5 w-3.5 text-[#F4F4F5] motion-safe:animate-pulse" />
                    <span>Analyzing journal...</span>
                  </div>
                  <div className="h-3 w-20 rounded-full obsidian-shimmer" />
                </div>
                <div className="space-y-3">
                  <div className="h-3.5 w-full rounded-lg obsidian-shimmer" />
                  <div className="h-3.5 w-11/12 rounded-lg obsidian-shimmer" />
                  <div className="h-3.5 w-4/5 rounded-lg obsidian-shimmer" />
                  <div className="h-3.5 w-3/5 rounded-lg obsidian-shimmer" />
                </div>
              </motion.div>
            ) : errorMsg ? (
              <motion.div
                key="ai-coach-error"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2, ease: obsidianEase }}
                className="bento-card p-6 border-rose-500/25 space-y-4"
              >
                <div className="text-sm font-semibold text-rose-400">Analysis Unavailable</div>
                <p className="text-xs text-zinc-300 leading-relaxed">{errorMsg}</p>
                <button
                  type="button"
                  onClick={run}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try Again
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="ai-coach-result"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: obsidianEase }}
                className="bento-card p-6 space-y-5"
              >
                <SafeMarkdownContent markdown={resultText} />
                {modelUsed && (
                  <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-zinc-500 font-num">
                    <span>Engine: {modelUsed}</span>
                    <span>Thinking: medium</span>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Bottom Action Footer */}
      <div className="border-t border-white/[0.08] bg-[#09090B]/95 px-4 sm:px-6 py-4">
        <div className="mx-auto max-w-3xl flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            disabled={loading || !resultText}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#1D1D22] text-xs font-semibold text-[#F4F4F5] hover:bg-[#272730] disabled:opacity-40 transition-colors cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>

          <button
            type="button"
            onClick={run}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white disabled:opacity-40 transition-colors cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Regenerate
          </button>
        </div>
      </div>
    </div>
  );
}
