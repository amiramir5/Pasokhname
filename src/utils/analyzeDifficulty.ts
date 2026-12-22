import { GoogleGenAI } from '@google/genai';
import type { BoundingBoxQuestion } from '../types/exam';
import { DIFFICULTY_PROMPT, parseDifficultyAssessments, type QuestionDifficulty } from './difficultyRubric';
import { callCustomProvider } from './customProvider';
import { callGroq, getAIProvider } from './groq';
import { FAST_MODEL } from './aiModels';

export async function analyzeQuestionDifficulty(boxes: BoundingBoxQuestion[], onProgress?: (results: QuestionDifficulty[]) => void): Promise<QuestionDifficulty[]> {
  const provider = getAIProvider();
  const size = provider === 'groq' ? 3 : 5;
  const results: QuestionDifficulty[] = [];
  let next = 0;
  let failure: Error | undefined;
  async function worker() {
    while (!failure && next < boxes.length) {
      const batch = boxes.slice(next, next + size);
      next += size;
      try {
        results.push(...await assessBatch(batch, provider));
        results.sort((a, b) => a.questionNumber - b.questionNumber);
        onProgress?.([...results]);
      } catch (error) {
        failure = error instanceof Error ? error : new Error('تحلیل سختی ناموفق بود.');
      }
    }
  }
  await Promise.all([worker(), worker()]);
  if (failure) throw failure;
  return results;
}

async function assessBatch(batch: BoundingBoxQuestion[], provider: ReturnType<typeof getAIProvider>) {
    const textInput = batch.map((box, index) => `Image ${index + 1}: questionNumber=${box.questionNumber}.`).join('\n');
    const imagesBase64 = batch.map(box => ({ mimeType: 'image/jpeg', data: box.croppedDataUrl! }));
    let assessments: unknown;
    if (provider !== 'gemini') {
      const data = await (provider === 'custom' ? callCustomProvider : callGroq)('difficulty', { textInput, imagesBase64 });
      assessments = data.assessments;
    } else {
      const key = localStorage.getItem('pasokhbarg_gemini_api_key') || '';
      const response = await fetch('/api/ai/difficulty', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { 'x-gemini-api-key': key } : {}) },
        body: JSON.stringify({ textInput, imagesBase64 }), signal: AbortSignal.timeout(125000),
      });
      if ((response.headers.get('content-type') || '').includes('application/json')) {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'تحلیل محتوای سؤال ناموفق بود.');
        assessments = data.assessments;
      } else {
        if (!key) throw new Error('کلید Gemini را تنظیم کن یا سرویس سفارشی را انتخاب کن.');
        const ai = new GoogleGenAI({ apiKey: key });
        const data = await ai.models.generateContent({ model: FAST_MODEL,
          contents: [{ role: 'user', parts: [{ text: `${DIFFICULTY_PROMPT}\n${textInput}` },
            ...imagesBase64.map(img => ({ inlineData: { mimeType: img.mimeType, data: img.data.split(',')[1] } }))] }],
          config: { responseMimeType: 'application/json', httpOptions: { timeout: 120000 } },
        });
        assessments = JSON.parse(data.text || '{}').assessments;
      }
    }
    return parseDifficultyAssessments(assessments, batch.map(b => b.questionNumber));
}
