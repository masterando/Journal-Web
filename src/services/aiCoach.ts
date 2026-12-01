import {
  AppLanguage,
  JournalDataV9,
  PartialExit,
  Trade,
} from '../types/journal';
import { formatRuleCheckLabel } from '../utils/i18n';

const LOCAL_CUSTOM_GEMINI_KEY_STORAGE = 'journal_local_custom_gemini_api_key';

export type AiCoachStyle = 'STRICT' | 'BALANCED' | 'ENCOURAGING' | 'CONCISE';

export function getLocalCustomGeminiKey(): string {
  try {
    return localStorage.getItem(LOCAL_CUSTOM_GEMINI_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setLocalCustomGeminiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (!trimmed) {
      localStorage.removeItem(LOCAL_CUSTOM_GEMINI_KEY_STORAGE);
    } else {
      localStorage.setItem(LOCAL_CUSTOM_GEMINI_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage quota errors
  }
}

function buildSystemInstruction(language: AppLanguage, style: string): string {
  const normalizedStyle = (style || 'BALANCED').toUpperCase();
  const langRule =
    language === 'ID'
      ? 'Respond entirely in natural, professional Bahasa Indonesia.'
      : 'Respond entirely in crisp, professional English.';

  const personaRule =
    normalizedStyle === 'STRICT'
      ? 'Adopt a strict institutional risk-desk coach tone: zero sugar-coating, directly call out rule violations, emotional leaks, and risk breaches with firm corrective directives.'
      : normalizedStyle === 'ENCOURAGING'
      ? 'Adopt a supportive, constructive performance coach tone: highlight discipline wins and progress first, frame mistakes as fixable habits, and give encouraging, practical next steps.'
      : normalizedStyle === 'CONCISE'
      ? 'Be ultra-concise and high-signal: use short bullet points, key metrics, and immediate actionable takeaways under 250 words.'
      : 'Adopt a balanced, objective performance coach tone: highlight repeatable strengths alongside concrete areas to tighten execution and risk discipline.';

  return [
    'You are an institutional trading performance coach analyzing a trader’s real journal data.',
    langRule,
    personaRule,
    'Use clean Markdown with section headings (###), bullet points, **bold** emphasis for key numbers/rules, and *italic* emphasis for psychological patterns. Do not output raw JSON or code fences.',
  ].join(' ');
}

function parseDataUrlImage(dataUrl: string): { mimeType: string; data: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

async function postAiCoachRequest(payload: {
  systemInstruction: string;
  prompt: string;
  images?: Array<{ mimeType: string; data: string }>;
}): Promise<{ text: string; modelUsed: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const customKey = getLocalCustomGeminiKey();
  if (customKey) {
    headers['X-Custom-Gemini-Key'] = customKey;
  }

  const res = await fetch('/api/ai-coach/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || `AI Coach request failed (HTTP ${res.status}).`);
  }
  return {
    text: String(json.text ?? ''),
    modelUsed: String(json.modelUsed ?? 'gemini-4-hydrogen'),
  };
}

export async function analyzePortfolioWithAiCoach(
  data: JournalDataV9,
  closedTrades: Trade[]
): Promise<{ text: string; modelUsed: string }> {
  const recent = [...closedTrades]
    .sort((a, b) => (b.closeTimeMillis ?? b.openTimeMillis) - (a.closeTimeMillis ?? a.openTimeMillis))
    .slice(0, 25);

  if (recent.length === 0) {
    throw new Error('Log at least 1 closed trade before running AI Coach portfolio analysis.');
  }

  const wins = recent.filter((tr) => tr.pnlDollar > 0);
  const losses = recent.filter((tr) => tr.pnlDollar < 0);
  const netPnl = recent.reduce((s, tr) => s + tr.pnlDollar, 0);
  const netR = recent.reduce((s, tr) => s + tr.pnlRMultiple, 0);
  const winRate = ((wins.length / recent.length) * 100).toFixed(1);

  const tradeLines = recent.map((tr) => {
    const dt = new Date(tr.closeTimeMillis ?? tr.openTimeMillis).toISOString().slice(0, 16).replace('T', ' ');
    return [
      `#${tr.tradeNumber} ${tr.marketType} ${tr.pair} ${tr.side} (${tr.leverage}x)`,
      `Status:${tr.status}`,
      `PnL:$${tr.pnlDollar.toFixed(2)} (${tr.pnlRMultiple.toFixed(2)}R, ${tr.pnlPercent.toFixed(2)}%)`,
      `Strategy:${tr.strategy || 'None'}`,
      `Rule:${formatRuleCheckLabel(tr.ruleCheck)}`,
      `Tags:${tr.tags || 'None'}`,
      `Emotion:${tr.emotionBefore || '-'}->${tr.emotionAfter || '-'}`,
      `Grade:${tr.grade || '-'}`,
      `Date:${dt}`,
      tr.lessonLearned ? `Lesson:"${tr.lessonLearned.slice(0, 100)}"` : '',
    ]
      .filter(Boolean)
      .join(' | ');
  });

  const prompt = [
    `Analyze the trader's last ${recent.length} closed trades:`,
    `Summary: Win Rate ${winRate}% (${wins.length}W / ${losses.length}L), Net PnL $${netPnl.toFixed(2)}, Net R ${netR.toFixed(2)}R.`,
    `Risk Limits Configured: Daily Loss -${data.settings.dailyLossLimitPct}%, Weekly Loss -${data.settings.weeklyLossLimitPct}%, Max Active Futures ${data.settings.maxActiveFutures}, Max Trades/Day ${data.settings.maxTradesPerDay}.`,
    '',
    'Trade Log:',
    ...tradeLines,
    '',
    'Deliver a structured coaching report covering:',
    '1. Edge & Performance Diagnosis (best vs worst strategies, pairs, and execution patterns)',
    '2. Rule Discipline & Emotional Leak Audit (compare Checked vs Some vs Not Checked outcomes)',
    '3. Concrete Next-Session Action Plan (3 specific, measurable rules to execute next)',
  ].join('\n');

  return postAiCoachRequest({
    systemInstruction: buildSystemInstruction(
      data.settings.appLanguage,
      data.settings.aiCoachStyle
    ),
    prompt,
  });
}

export async function reviewSingleTradeWithAiCoach(
  data: JournalDataV9,
  trade: Trade,
  partials: PartialExit[]
): Promise<{ text: string; modelUsed: string; attachedCharts: number }> {
  const images: Array<{ mimeType: string; data: string }> = [];
  const beforeImg = parseDataUrlImage(trade.screenshotPath);
  const afterImg = parseDataUrlImage(trade.afterScreenshotPath);

  if (beforeImg) images.push(beforeImg);
  if (afterImg) images.push(afterImg);

  const chartContext =
    beforeImg && afterImg
      ? 'Two chart screenshots are attached in order: (1) Before Entry chart, (2) After Outcome chart. Explicitly analyze price structure, entry location, stop placement, and exit execution visible in the charts.'
      : beforeImg
      ? 'One chart screenshot is attached: Before Entry chart. Evaluate the setup structure, stop loss placement, and target alignment.'
      : afterImg
      ? 'One chart screenshot is attached: After Outcome chart. Evaluate the exit timing and trade management.'
      : 'No chart screenshots were attached to this trade.';

  const partialText =
    partials.length > 0
      ? partials
          .map(
            (p) =>
              `${p.label}: ${p.closedPercent}% @ ${p.exitPrice} ($${p.realizedPnlDollar.toFixed(2)}, ${p.realizedPnlR.toFixed(2)}R)`
          )
          .join('; ')
      : 'None';

  const prompt = [
    `Perform a detailed single-trade review for Trade #${trade.tradeNumber}:`,
    `Market: ${trade.marketType} | Pair: ${trade.pair} | Side: ${trade.side} | Leverage: ${trade.leverage}x`,
    `Status: ${trade.status} | Rule Check: ${formatRuleCheckLabel(trade.ruleCheck)} | Breakeven Moved: ${trade.isBreakevenMoved ? 'Yes' : 'No'}`,
    `Prices: Entry ${trade.entryPrice} | SL ${trade.stopLossPrice ?? 'None'} | TP ${trade.takeProfitPrice ?? 'None'} | Exit ${trade.exitPrice ?? 'Still Open'}`,
    `Risk & Outcome: Risk ${trade.riskPercent}% (Account $${trade.accountBalanceAtEntry.toFixed(2)}) | Net PnL $${trade.pnlDollar.toFixed(2)} | ${trade.pnlRMultiple.toFixed(2)}R | ${trade.pnlPercent.toFixed(2)}% | Fee $${trade.feeDollar.toFixed(2)}`,
    `Strategy: ${trade.strategy || 'Unspecified'} | Tags: ${trade.tags || 'None'} | Grade: ${trade.grade || 'Ungraded'}`,
    `Partial Exits: ${partialText}`,
    `Before Thesis: ${trade.reasonBefore || 'None'}`,
    `Emotion Before: ${trade.emotionBefore || 'Unspecified'} | Emotion After: ${trade.emotionAfter || 'Unspecified'}`,
    `Trader Lesson: ${trade.lessonLearned || 'None'}`,
    '',
    chartContext,
    '',
    'Structure the review into:',
    '1. Setup & Risk Quality',
    '2. Execution & Management Review (including chart reading if screenshots are attached)',
    '3. Process Verdict & 1 Key Improvement',
  ].join('\n');

  const res = await postAiCoachRequest({
    systemInstruction: buildSystemInstruction(
      data.settings.appLanguage,
      data.settings.aiCoachStyle
    ),
    prompt,
    images,
  });

  return {
    ...res,
    attachedCharts: images.length,
  };
}
