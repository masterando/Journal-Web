import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.8-flash';
const RETRY_DELAY_MS = 1500;

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

interface InlineImageInput {
  mimeType: string;
  data: string;
}

interface CoachRequestBody {
  systemInstruction?: string;
  prompt?: string;
  images?: InlineImageInput[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as { status?: number; code?: number; statusCode?: number; message?: string };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.code === 'number') return e.code;
  if (typeof e.statusCode === 'number') return e.statusCode;
  const msg = String(e.message ?? '');
  if (msg.includes('503') || msg.toLowerCase().includes('unavailable')) return 503;
  if (msg.includes('429') || msg.toLowerCase().includes('resource_exhausted')) return 429;
  if (msg.includes('404')) return 404;
  return null;
}

async function callGeminiModel(
  ai: GoogleGenAI,
  model: string,
  systemInstruction: string,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>
): Promise<string> {
  const isPrimary = model === PRIMARY_MODEL;
  const response = await ai.models.generateContent({
    model,
    contents: { parts },
    config: {
      systemInstruction,
      ...(isPrimary
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } }
        : {}),
    },
  });
  const text = response.text?.trim();
  if (!text) {
    throw new Error('Model returned an empty response.');
  }
  return text;
}

async function generateWithRetryAndFallback(
  apiKey: string,
  systemInstruction: string,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>
): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  // Attempt 1: Primary model (gemini-4-hydrogen)
  try {
    const text = await callGeminiModel(ai, PRIMARY_MODEL, systemInstruction, parts);
    return { text, modelUsed: PRIMARY_MODEL };
  } catch (err) {
    const status = getHttpStatus(err);
    // Automatic HTTP 503/429 retry (1500ms delay) on primary model
    if (status === 503 || status === 429) {
      await sleep(RETRY_DELAY_MS);
      try {
        const text = await callGeminiModel(ai, PRIMARY_MODEL, systemInstruction, parts);
        return { text, modelUsed: PRIMARY_MODEL };
      } catch (retryErr) {
        // Proceed to fallback model
        const fallbackText = await callGeminiModel(ai, FALLBACK_MODEL, systemInstruction, parts).catch(
          () => {
            throw retryErr;
          }
        );
        return { text: fallbackText, modelUsed: FALLBACK_MODEL };
      }
    }

    // Automatic fallback to gemini-3.8-flash on model unavailability/overload
    try {
      const fallbackText = await callGeminiModel(ai, FALLBACK_MODEL, systemInstruction, parts);
      return { text: fallbackText, modelUsed: FALLBACK_MODEL };
    } catch {
      throw err;
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.post('/api/ai-coach/analyze', async (req, res) => {
    try {
      const customKeyHeader = req.header('X-Custom-Gemini-Key')?.trim();
      const apiKey = customKeyHeader || process.env.GEMINI_API_KEY?.trim();

      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({
          error:
            'Gemini API key is not configured. Configure GEMINI_API_KEY in Secrets or add a local Custom Gemini API Key in Settings > AI Coach & Capital.',
        });
        return;
      }

      const body = (req.body ?? {}) as CoachRequestBody;
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      const systemInstruction =
        typeof body.systemInstruction === 'string' ? body.systemInstruction.trim() : '';

      if (!prompt || prompt.length > 60_000) {
        res.status(400).json({ error: 'Invalid or missing analysis prompt.' });
        return;
      }

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (Array.isArray(body.images)) {
        const safeImages = body.images.slice(0, 2);
        for (const img of safeImages) {
          if (
            img &&
            typeof img.mimeType === 'string' &&
            typeof img.data === 'string' &&
            ALLOWED_IMAGE_MIMES.has(img.mimeType) &&
            img.data.length > 0 &&
            img.data.length <= 6_000_000
          ) {
            parts.push({
              inlineData: {
                mimeType: img.mimeType,
                data: img.data,
              },
            });
          }
        }
      }

      parts.push({ text: prompt });

      const result = await generateWithRetryAndFallback(apiKey, systemInstruction, parts);
      res.json(result);
    } catch (err) {
      const status = getHttpStatus(err) ?? 500;
      const message =
        err instanceof Error ? err.message : 'AI Coach failed to generate analysis.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Journal server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
