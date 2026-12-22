import { GoogleGenAI } from '@google/genai';
import type { BoundingBoxQuestion } from '../types/exam';
import { DIFFICULTY_PROMPT, parseDifficultyAssessments, type QuestionDifficulty } from './difficultyRubric';
import { callCustomProvider } from './customProvider';
import { callGroq, getAIProvider } from './groq';
import { FAST_MODEL } from './aiModels';

/** Batches keep image requests small; an incomplete batch is explicitly reported by the caller. */
export async function analyzeQuestionDifficulty(boxes: BoundingBoxQuestion[], onProgress?: (done: number) => void): Promise<QuestionDifficulty[]> {
  const results: QuestionDifficulty[] = [];
  for (let i = 0; i < boxes.length; i += 3) {
    const batch = boxes.slice(i, i + 3);
    const textInput = batch.map((box, index) => `Image ${index + 1}: questionNumber=${box.questionNumber}.`).join('\n');
    const imagesBase64 = batch.map(box => ({ mimeType: 'image/jpeg', data: box.croppedDataUrl! }));
    const provider = getAIProvider();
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
    results.push(...parseDifficultyAssessments(assessments, batch.map(b => b.questionNumber)));
    onProgress?.(Math.min(i + batch.length, boxes.length));
  }
  return results;
}
