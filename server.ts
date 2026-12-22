import express from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { requestGroq, GroqTask } from './src/utils/groq';
import { callCustomProvider } from './src/utils/customProvider';
import { DIFFICULTY_PROMPT } from './src/utils/difficultyRubric';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// فقط مدل‌های قابل استفاده روی پلن رایگان (Argon/Carbon/3.8 فقط با کلید پرداختی کار می‌کنند)
const CHEAPEST_MODEL = 'gemini-3.5-flash-lite';
const FAST_MODEL = 'gemini-3.6-flash';
const STRONG_MODEL = 'gemini-4-hydrogen';
const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-4-hydrogen',
]);

function isUsableKey(key: string | undefined | null): key is string {
  if (!key) return false;
  const trimmed = key.trim();
  return (
    trimmed.length > 10 &&
    trimmed !== 'MY_GEMINI_API_KEY' &&
    trimmed !== 'YOUR_API_KEY'
  );
}

function resolveApiKey(req: express.Request): string | null {
  const headerKey = req.headers['x-gemini-api-key'];
  if (typeof headerKey === 'string' && isUsableKey(headerKey)) {
    return headerKey.trim();
  }
  if (isUsableKey(process.env.GEMINI_API_KEY)) {
    return process.env.GEMINI_API_KEY!.trim();
  }
  return null;
}

function createGenAIClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'خطای ناشناخته');
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return 'کلید Gemini API نامعتبر است. لطفاً کلید را بررسی و مجدداً ذخیره کنید.';
  }
  if (lower.includes('403') || lower.includes('permission')) {
    return 'دسترسی کلید API به این مدل محدود شده یا فعال نیست.';
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return 'سرور این مدل موقتاً شلوغ است (503). لطفاً چند ثانیه بعد دوباره تلاش کنید.';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return 'سهمیه (Quota) یا محدودیت نرخ درخواست کلید API به پایان رسیده است.';
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return 'مدل انتخاب‌شده در دسترس نیست یا نام آن پشتیبانی نمی‌شود.';
  }
  return raw;
}

function isTransientError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('overloaded') ||
    msg.includes('timeout')
  );
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withTransientRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err) || attempt === retries) {
        throw err;
      }
      await sleep(1200 * (attempt + 1));
    }
  }
  throw lastErr;
}

interface RawDetectedQuestion {
  questionNumber?: number;
  box_2d?: number[];
  ymin?: number;
  xmin?: number;
  ymax?: number;
  xmax?: number;
}

interface NormalizedQuestionBox {
  questionNumber: number;
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

function normalizeAndSortBoxes(
  rawList: RawDetectedQuestion[],
  startingQuestionNumber: number
): NormalizedQuestionBox[] {
  const normalized: NormalizedQuestionBox[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const q = rawList[i];
    let ymin = 0;
    let xmin = 0;
    let ymax = 0;
    let xmax = 0;

    if (Array.isArray(q.box_2d) && q.box_2d.length >= 4) {
      ymin = Number(q.box_2d[0]);
      xmin = Number(q.box_2d[1]);
      ymax = Number(q.box_2d[2]);
      xmax = Number(q.box_2d[3]);
    } else {
      ymin = Number(q.ymin);
      xmin = Number(q.xmin);
      ymax = Number(q.ymax);
      xmax = Number(q.xmax);
    }

    if (![ymin, xmin, ymax, xmax].every((n) => Number.isFinite(n))) continue;

    // اطمینان از ترتیب صحیح و محدوده 0..1000
    const y1 = Math.max(0, Math.min(990, Math.min(ymin, ymax)));
    const y2 = Math.min(1000, Math.max(10, Math.max(ymin, ymax)));
    const x1 = Math.max(0, Math.min(990, Math.min(xmin, xmax)));
    const x2 = Math.min(1000, Math.max(10, Math.max(xmin, xmax)));

    // حذف باکس‌های خیلی کوچک یا نویز
    if (y2 - y1 < 22 || x2 - x1 < 40) continue;

    // افزودن حاشیه امن دست‌ودلبازتر تا متن، گزینه‌ها و شکل‌ها بریده نشوند
    const padY = 14;
    const padX = 14;
    const qNum = Number(q.questionNumber);

    normalized.push({
      questionNumber: Number.isInteger(qNum) && qNum >= 1 ? qNum : startingQuestionNumber + i,
      ymin: Math.max(0, Math.round(y1 - padY)),
      xmin: Math.max(0, Math.round(x1 - padX)),
      ymax: Math.min(1000, Math.round(y2 + padY)),
      xmax: Math.min(1000, Math.round(x2 + padX)),
    });
  }

  // تشخیص دوستونی بودن صفحه (اگر باکس‌هایی در نیمه راست و نیمه چپ کنار هم باشند)
  const hasRightCol = normalized.some((b) => b.xmin >= 420 && b.xmax - b.xmin < 560);
  const hasLeftCol = normalized.some((b) => b.xmax <= 580 && b.xmax - b.xmin < 560);
  const isTwoColumn = hasRightCol && hasLeftCol;

  normalized.sort((a, b) => {
    if (isTwoColumn) {
      const aCenter = (a.xmin + a.xmax) / 2;
      const bCenter = (b.xmin + b.xmax) / 2;
      const aInRight = aCenter >= 500;
      const bInRight = bCenter >= 500;
      if (aInRight !== bInRight) return aInRight ? -1 : 1;
    }
    return a.ymin - b.ymin;
  });

  return normalized;
}

function needsModelEscalation(boxes: NormalizedQuestionBox[]): boolean {
  if (boxes.length === 0) return true;

  // اگر فقط ۱ یا ۲ باکس در صفحه است و یکی از آن‌ها بیش از ۵۵٪ ارتفاع صفحه را گرفته،
  // احتمال ادغام چند سوال در یک باکس بسیار بالاست
  const hugeBox = boxes.some((b) => b.ymax - b.ymin > 550);
  if (boxes.length <= 2 && hugeBox) return true;

  // اگر باکس خیلی بزرگی (> ۴۸٪ ارتفاع) در کنار چند باکس دیگر باشد هم مشکوک به ادغام است
  if (boxes.some((b) => b.ymax - b.ymin > 620)) return true;

  return false;
}

async function runDetectQuestionsWithModel(
  ai: GoogleGenAI,
  model: string,
  thinkingLevel: ThinkingLevel,
  cleanBase64: string,
  mimeType: string,
  startingQuestionNumber: number
): Promise<NormalizedQuestionBox[]> {
  const prompt = `شما یک سیستم بینایی ماشین فوق‌دقیق برای تفکیک و برش (Crop) تک‌تک سوالات آزمون‌های چهارگزینه‌ای فارسی (کنکور و مدارس) هستید.

وظیفه شما: تمام سوالات تستی موجود در این صفحه را به‌صورت **جداگانه** پیدا کنید و برای هر سوال فقط یک باکس ` + '`box_2d`' + ` در قالب [ymin, xmin, ymax, xmax] با مقیاس نرمال‌شده 0 تا 1000 برگردانید.

قوانین بسیار حیاتی برای جلوگیری از ناقص ماندن گزینه‌ها:
1. **دربرگیری کامل هر ۴ گزینه**: اکثر تست‌ها دارای ۴ گزینه هستند (۱ تا ۴ یا الف تا د). حد پایین باکس (ymax) باید حتماً کاملاً پایین‌تر از آخرین سطر گزینه ۴ یا گزینه «د» قرار گیرد. هرگز قبل از اتمام کامل هر ۴ گزینه سوال، باکس را نبندید!
2. **هر سوال = یک باکس مستقل**: هرگز چند سوال متوالی را در یک باکس ادغام نکنید! با دیدن شماره سوال بعدی یا شروع تست بعد، باکس قبلی بسته شود.
3. **محتوای کامل هر باکس**: شامل شماره سوال، صورت سوال، شکل‌ها/نمودارها و تمام گزینه‌های ۱ و ۲ و ۳ و ۴ باشد.
4. **حاشیه تنفس کافی**: در چهار طرف سوال (بالا، پایین زیر گزینه‌ها، چپ و راست) فاصله آزاد بگذارید تا هیچ حروفی لبه‌مرزی و بریده نشود.
5. **چیدمان دوستونی**: اگر صفحه دو ستونی است، ابتدا سوالات ستون راست (از بالا به پایین) و سپس ستون چپ را با ` + '`xmin`' + ` و ` + '`xmax`' + ` محدود به همان ستون استخراج کنید.
6. **شماره‌گذاری**: عدد واقعی کنار سوال را در ` + '`questionNumber`' + ` بخوانید؛ اگر خوانا نبود از ${startingQuestionNumber} به ترتیب ادامه دهید.`;

  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questions: {
            type: Type.ARRAY,
            description: 'لیست تمام سوالات جداگانه موجود در صفحه',
            items: {
              type: Type.OBJECT,
              properties: {
                questionNumber: {
                  type: Type.INTEGER,
                  description: 'شماره سوال خوانده‌شده از تصویر',
                },
                box_2d: {
                  type: Type.ARRAY,
                  description: 'مختصات باکس سوال به ترتیب [ymin, xmin, ymax, xmax] بین 0 تا 1000',
                  items: { type: Type.INTEGER },
                },
              },
              required: ['questionNumber', 'box_2d'],
            },
          },
        },
        required: ['questions'],
      },
    },
  });

  const rawText = (response.text ?? '{"questions":[]}').trim();
  const parsed = JSON.parse(rawText) as { questions?: RawDetectedQuestion[] };
  return normalizeAndSortBoxes(
    Array.isArray(parsed.questions) ? parsed.questions : [],
    startingQuestionNumber
  );
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Allow large payloads for PDF page images and high-res exam scans
  app.use(express.json({ limit: '50mb' }));
  // Private local credentials never leave the server or enter the public bundle.
  const localOnly: express.RequestHandler = (req, res, next) => {
    const remote = req.socket.remoteAddress;
    const origin = req.get('origin');
    const pages = process.env.ALLOW_PASOKHNAME_PAGES === '1' && origin === 'https://amiramir5.github.io';
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote || '') ||
        !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.get('host') || '') ||
        (!pages && ((origin && origin !== `${req.protocol}://${req.get('host')}`) ||
        req.get('sec-fetch-site') === 'cross-site'))) {
      res.status(403).json({ error: 'این اتصال فقط از برنامهٔ محلی همین دستگاه مجاز است.' });
      return;
    }
    if (pages) {
      res.vary('Origin');
      res.set('Access-Control-Allow-Origin', origin);
      if (req.method === 'OPTIONS') {
        res.set('Access-Control-Allow-Methods', 'GET, POST');
        res.set('Access-Control-Allow-Headers', 'Content-Type');
        res.set('Access-Control-Allow-Private-Network', 'true');
        res.sendStatus(204); return;
      }
      if (req.method === 'POST' && !req.is('application/json')) { res.sendStatus(415); return; }
    }
    next();
  };
  app.options(['/api/ai/custom', '/api/ai/custom/config'], localOnly, (_req, res) => res.sendStatus(204));
  app.get('/api/ai/custom/config', localOnly, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ configured: Boolean(process.env.CUSTOM_AI_API_KEY && process.env.CUSTOM_AI_BASE_URL && process.env.CUSTOM_AI_MODEL), baseUrl: process.env.CUSTOM_AI_BASE_URL || '', model: process.env.CUSTOM_AI_MODEL || '' });
  });
  app.post('/api/ai/custom', localOnly, async (req, res) => {
    const { task, payload } = req.body || {};
    if (!['test', 'detect', 'answers', 'difficulty'].includes(task) || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      res.status(400).json({ error: 'درخواست سرویس سفارشی معتبر نیست.' }); return;
    }
    if (!process.env.CUSTOM_AI_API_KEY || !process.env.CUSTOM_AI_BASE_URL || !process.env.CUSTOM_AI_MODEL) {
      res.status(400).json({ error: 'سرویس سفارشی در تنظیمات خصوصی سرور محلی تنظیم نشده است.' }); return;
    }
    try {
      res.set('Cache-Control', 'no-store');
      res.json(await callCustomProvider(task, payload, { baseUrl: process.env.CUSTOM_AI_BASE_URL, model: process.env.CUSTOM_AI_MODEL, apiKey: process.env.CUSTOM_AI_API_KEY }));
    } catch (error) { res.status(502).json({ error: error instanceof Error ? error.message : 'خطای سرویس سفارشی' }); }
  });
  app.post('/api/ai/groq', async (req, res) => {
    // A local proxy must not become a cross-origin relay for the server's API key.
    const origin = req.get('origin');
    if (origin && origin !== `${req.protocol}://${req.get('host')}`) {
      res.status(403).json({ error: 'درخواست از مبدأ مجاز نیست.' });
      return;
    }
    const task = req.body?.task as GroqTask;
    if (!['test', 'detect', 'answers', 'difficulty'].includes(task) || !req.body?.payload || typeof req.body.payload !== 'object') {
      res.status(400).json({ error: 'درخواست Groq معتبر نیست.' });
      return;
    }
    const key = req.get('x-groq-api-key') || process.env.GROQ_API_KEY || '';
    try { res.json(await requestGroq(key, task, req.body.payload)); }
    catch (error) { res.status(502).json({ error: error instanceof Error ? error.message : 'خطای Groq' }); }
  });

  app.post('/api/ai/difficulty', async (req, res) => {
    const origin = req.get('origin');
    if (origin && origin !== `${req.protocol}://${req.get('host')}`) { res.status(403).json({ error: 'مبدأ مجاز نیست.' }); return; }
    const key = resolveApiKey(req);
    if (!key) { res.status(400).json({ error: 'کلید Gemini تنظیم نشده است.' }); return; }
    const { textInput, imagesBase64 } = req.body || {};
    if (typeof textInput !== 'string' || !Array.isArray(imagesBase64) || imagesBase64.length < 1 || imagesBase64.length > 3 ||
      imagesBase64.some(img => !img || typeof img.data !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=\s]+$/.test(img.data))) {
      res.status(400).json({ error: 'تصویر سؤال معتبر نیست.' }); return;
    }
    try {
      const result = await createGenAIClient(key).models.generateContent({ model: FAST_MODEL,
        contents: [{ role: 'user', parts: [{ text: `${DIFFICULTY_PROMPT}\n${textInput}` },
          ...imagesBase64.map(img => ({ inlineData: { mimeType: 'image/jpeg', data: img.data.split(',')[1] } }))] }],
        config: { responseMimeType: 'application/json', httpOptions: { timeout: 120000 } },
      });
      res.set('Cache-Control', 'no-store').json(JSON.parse(result.text || '{}'));
    } catch { res.status(502).json({ error: 'تحلیل Gemini ناموفق بود؛ اتصال و سهمیه را بررسی کن.' }); }
  });

  // 0. Endpoint: Check server AI key status
  app.get('/api/ai/status', (_req, res) => {
    res.json({
      hasServerKey: isUsableKey(process.env.GEMINI_API_KEY),
      defaultModel: FAST_MODEL,
      supportedModels: ['auto', CHEAPEST_MODEL, FAST_MODEL, STRONG_MODEL],
    });
  });

  // 0.1 Endpoint: Save API key to runtime env & local .env file
  app.post('/api/ai/save-key', (req, res) => {
    try {
      const { apiKey } = req.body as { apiKey?: string };
      if (!isUsableKey(apiKey)) {
        res.status(400).json({
          success: false,
          error: 'کلید واردشده معتبر به نظر نمی‌رسد (باید حداقل ۱۰ کاراکتر باشد).',
        });
        return;
      }

      const cleanKey = apiKey.trim();
      process.env.GEMINI_API_KEY = cleanKey;

      let savedToEnvFile = false;
      try {
        const envPath = path.join(__dirname, '.env');
        let envContent = '';
        if (fs.existsSync(envPath)) {
          envContent = fs.readFileSync(envPath, 'utf8');
        }
        if (/^GEMINI_API_KEY=.*$/m.test(envContent)) {
          envContent = envContent.replace(/^GEMINI_API_KEY=.*$/m, `GEMINI_API_KEY="${cleanKey}"`);
        } else {
          envContent = `${envContent.trimEnd()}\nGEMINI_API_KEY="${cleanKey}"\n`.trimStart();
        }
        fs.writeFileSync(envPath, envContent, 'utf8');
        savedToEnvFile = true;
      } catch {
        // در محیط‌های Read-only مثل برخی سرورهای ابری، فقط در حافظه و مرورگر نگهداری می‌شود
        savedToEnvFile = false;
      }

      res.json({
        success: true,
        savedToEnvFile,
      });
    } catch (error: unknown) {
      res.status(500).json({
        success: false,
        error: formatGeminiError(error),
      });
    }
  });

  // 0.2 Endpoint: Real live connection test against Gemini API
  app.post('/api/ai/test-connection', async (req, res) => {
    const startTime = Date.now();
    try {
      const { apiKey: bodyKey, model: requestedModel } = req.body as {
        apiKey?: string;
        model?: string;
      };

      const effectiveKey = isUsableKey(bodyKey) ? bodyKey.trim() : resolveApiKey(req);
      if (!effectiveKey) {
        res.status(400).json({
          success: false,
          error: 'کلید Gemini API در مرورگر یا فایل .env سرور تنظیم نشده است.',
        });
        return;
      }

      const targetModel =
        requestedModel && ALLOWED_MODELS.has(requestedModel) ? requestedModel : FAST_MODEL;

      const ai = createGenAIClient(effectiveKey);
      const response = await ai.models.generateContent({
        model: targetModel,
        contents: 'فقط کلمه OK را بنویس.',
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 16,
        },
      });

      const latencyMs = Date.now() - startTime;
      const reply = (response.text ?? '').trim();

      res.json({
        success: true,
        model: targetModel,
        latencyMs,
        reply: reply || 'OK',
      });
    } catch (error: unknown) {
      res.status(500).json({
        success: false,
        latencyMs: Date.now() - startTime,
        error: formatGeminiError(error),
      });
    }
  });

  // 1. Endpoint: Extract Answer Key from Text, Image(s), or PDF Page Images
  app.post('/api/ai/extract-answers', async (req, res) => {
    try {
      const { textInput, imagesBase64, expectedCount, model: requestedModel, includeExplanations } =
        req.body as {
          textInput?: string;
          imagesBase64?: { mimeType: string; data: string }[];
          expectedCount?: number;
          model?: string;
          includeExplanations?: boolean;
        };

      const apiKey = resolveApiKey(req);
      if (!apiKey) {
        res.status(401).json({
          success: false,
          error: 'کلید Gemini API تنظیم نشده است. از بخش تنظیمات یا کادر کلید API در همین صفحه کلید خود را وارد کنید.',
        });
        return;
      }

      const ai = createGenAIClient(apiKey);
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (Array.isArray(imagesBase64) && imagesBase64.length > 0) {
        for (const img of imagesBase64) {
          if (img && img.data) {
            const cleanBase64 = img.data.includes(',') ? img.data.split(',')[1] : img.data;
            parts.push({
              inlineData: {
                mimeType: img.mimeType || 'image/jpeg',
                data: cleanBase64,
              },
            });
          }
        }
      }

      const wantExplanations = Boolean(includeExplanations);
      const countHint = expectedCount
        ? `تعداد کل سوالات این درس حدود ${expectedCount} سوال است.`
        : '';
      const promptText = `تو یک استخراج‌کنندهٔ دقیق «کلید پاسخنامه» هستی و فقط دو چیز را برمی‌گردانی: شماره سوال و شماره گزینه صحیح (۱ تا ۴).

${countHint}

قواعد قطعی (حتی اگر پاسخنامه تشریحی و طولانی باشد):
1) پاسخنامه ممکن است برای هر سوال تا دو صفحه توضیح، استدلال یا محاسبه داشته باشد. تو نباید متن تشریحی را بخوانی یا خلاصه کنی؛ فقط همان جمله/نشانه‌ای را پیدا کن که گزینه صحیح را اعلام می‌کند: «پاسخ: گزینه ۳»، «پاسخ صحیح: ب»، «گزینه درست: ۲»، تیک کنار یک گزینه، یا عبارت «درست است».
2) برای هر سوال فقط یک رکورد با questionNumber و correctOption خروجی بده.
3) حروف الف=۱، ب=۲، ج=۳، د=۴ (و A=1, B=2, C=3, D=4) و اعداد فارسی/عربی را به عدد ۱ تا ۴ تبدیل کن.
4) اگر گزینه صحیح یک سوال قطعی نیست یا حذف/چندپاسخه است، آن سوال را نادیده بگیر و حدس نزن.
5) هیچ توضیح، متن اضافه، مقدمه یا نتیجه‌گیری برنگردان.
${wantExplanations ? '6) فقط برای هر سوال یک جمله خیلی کوتاه (حداکثر ۱۵ کلمه) به‌عنوان دلیل در فیلد explanation بنویس.' : '6) فیلد explanation را هرگز برنگردان.'}
${textInput ? `\nمتن پاسخنامه/کلید:\n${textInput}` : ''}`;

      parts.push({ text: promptText });

      const isAuto = !requestedModel || requestedModel === 'auto' || !ALLOWED_MODELS.has(requestedModel);
      const primaryModel = isAuto
        ? CHEAPEST_MODEL
        : ALLOWED_MODELS.has(requestedModel)
        ? requestedModel
        : CHEAPEST_MODEL;

      // توکن‌های فکر کردن مدل هم از این سقف کم می‌شوند؛ سقف کم باعث ناتمام ماندن کلید می‌شد.
      const maxOutputTokens = Math.min(
        8192,
        Math.max(1024, (expectedCount || 40) * (wantExplanations ? 70 : 40))
      );

      const answerItemProperties: Record<string, unknown> = {
        questionNumber: {
          type: Type.INTEGER,
          description: 'شماره سوال (از 1 به بالا)',
        },
        correctOption: {
          type: Type.INTEGER,
          description: 'گزینه صحیح عددی بین 1 تا 4',
        },
      };
      if (wantExplanations) {
        answerItemProperties.explanation = {
          type: Type.STRING,
          description: 'دلیل کوتاه صحیح بودن گزینه (حداکثر یک جمله)',
        };
      }

      const callExtract = async (modelName: string, level: ThinkingLevel) => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: { parts },
          config: {
            thinkingConfig: { thinkingLevel: level },
            maxOutputTokens,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answers: {
                  type: Type.ARRAY,
                  description: 'لیست کلید سوالات استخراج شده',
                  items: {
                    type: Type.OBJECT,
                    properties: answerItemProperties,
                    required: wantExplanations
                      ? ['questionNumber', 'correctOption', 'explanation']
                      : ['questionNumber', 'correctOption'],
                  },
                },
              },
              required: ['answers'],
            },
          },
        });
        const rawText = (response.text ?? '{"answers":[]}').trim();
        const parsed = JSON.parse(rawText);
        return Array.isArray(parsed.answers) ? parsed.answers : [];
      };

      const chain = Array.from(
        new Set(
          isAuto
            ? [CHEAPEST_MODEL, FAST_MODEL, STRONG_MODEL]
            : [primaryModel, FAST_MODEL, STRONG_MODEL]
        )
      );

      let modelUsed = primaryModel;
      let answers: Array<Record<string, unknown>> = [];
      let lastErr: unknown;

      for (let idx = 0; idx < chain.length; idx++) {
        const candidateModel = chain[idx];
        const level =
          candidateModel === STRONG_MODEL || candidateModel === FAST_MODEL
            ? ThinkingLevel.MEDIUM
            : ThinkingLevel.LOW;
        try {
          answers = await withTransientRetry(() => callExtract(candidateModel, level), 1);
          if (answers.length > 0) {
            modelUsed = candidateModel;
            break;
          }
        } catch (err) {
          lastErr = err;
          if (idx === chain.length - 1) {
            throw err;
          }
        }
      }

      if (answers.length === 0) {
        res.status(422).json({
          success: false,
          modelUsed,
          error: lastErr
            ? formatGeminiError(lastErr)
            : 'در صفحات انتخاب‌شده هیچ کلید پاسخی پیدا نشد. محدوده صفحه را بررسی کنید یا از تب «از متن» / جدول دستی استفاده کنید.',
        });
        return;
      }

      res.json({
        success: true,
        modelUsed,
        answers,
      });
    } catch (error: unknown) {
      const errMessage = formatGeminiError(error);
      console.error('Error in /api/ai/extract-answers:', errMessage);
      res.status(500).json({
        success: false,
        error: errMessage,
      });
    }
  });

  // 2. Endpoint: AI Vision Question Bounding Box Detection for Auto-Cropping Exam Sheets
  app.post('/api/ai/detect-questions', async (req, res) => {
    try {
      const { imageBase64, mimeType, pageIndex, startingQuestionNumber, model: requestedModel } =
        req.body as {
          imageBase64: string;
          mimeType?: string;
          pageIndex?: number;
          startingQuestionNumber?: number;
          model?: string;
        };

      if (!imageBase64) {
        res.status(400).json({ success: false, error: 'تصویر برگه سوال ارسال نشده است.' });
        return;
      }

      const apiKey = resolveApiKey(req);
      if (!apiKey) {
        res.status(401).json({
          success: false,
          error: 'کلید Gemini API تنظیم نشده است. لطفاً ابتدا کلید API را در تنظیمات یا کادر بالای همین بخش وارد و تست کنید.',
        });
        return;
      }

      const ai = createGenAIClient(apiKey);
      const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const startNum = startingQuestionNumber || 1;
      const imgMime = mimeType || 'image/jpeg';

      const isAuto = !requestedModel || requestedModel === 'auto';
      const primaryModel = isAuto
        ? FAST_MODEL
        : ALLOWED_MODELS.has(requestedModel)
        ? requestedModel
        : FAST_MODEL;

      let modelUsed = primaryModel;
      let escalated = false;
      let questions: NormalizedQuestionBox[] = [];

      const fallbackChain = Array.from(
        new Set([primaryModel, FAST_MODEL, CHEAPEST_MODEL, STRONG_MODEL])
      );

      let lastErr: unknown;
      let succeeded = false;

      for (let idx = 0; idx < fallbackChain.length; idx++) {
        const candidateModel = fallbackChain[idx];
        const level =
          candidateModel === STRONG_MODEL ? ThinkingLevel.HIGH : ThinkingLevel.MEDIUM;
        try {
          questions = await withTransientRetry(
            () =>
              runDetectQuestionsWithModel(
                ai,
                candidateModel,
                level,
                cleanBase64,
                imgMime,
                startNum
              ),
            1
          );
          modelUsed = candidateModel;
          if (idx > 0) escalated = true;

          // اگر در حالت خودکار هستیم و خروجی مشکوک به ادغام چند سوال یا خالی است، به مدل قوی‌تر ارتقا می‌دهیم
          if (
            idx === 0 &&
            isAuto &&
            needsModelEscalation(questions) &&
            candidateModel !== STRONG_MODEL
          ) {
            try {
              const strongBoxes = await withTransientRetry(
                () =>
                  runDetectQuestionsWithModel(
                    ai,
                    STRONG_MODEL,
                    ThinkingLevel.HIGH,
                    cleanBase64,
                    imgMime,
                    startNum
                  ),
                1
              );
              if (strongBoxes.length >= questions.length) {
                questions = strongBoxes;
                modelUsed = STRONG_MODEL;
                escalated = true;
              }
            } catch {
              // اگر مدل قوی‌تر موقتاً شلوغ بود، همان نتیجه مدل اول را نگه می‌داریم
            }
          }

          succeeded = true;
          break;
        } catch (err) {
          lastErr = err;
          if (!isTransientError(err) && !isAuto) {
            throw err;
          }
        }
      }

      if (!succeeded) {
        throw lastErr;
      }

      res.json({
        success: true,
        pageIndex: pageIndex ?? 0,
        modelUsed,
        escalated,
        questions,
      });
    } catch (error: unknown) {
      const errMessage = formatGeminiError(error);
      console.error('Error in /api/ai/detect-questions:', errMessage);
      res.status(500).json({
        success: false,
        error: errMessage,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, process.env.ALLOW_PASOKHNAME_PAGES === '1' ? '127.0.0.1' : '0.0.0.0', () => {
    console.log(`Pasokhbarg Server running on http://localhost:${PORT}`);
  });
}

startServer();
