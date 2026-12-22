import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeQuestionDifficulty } from './analyzeDifficulty';
import type { BoundingBoxQuestion } from '../types/exam';

for (const provider of ['custom', 'groq']) {
  test(`${provider}: bounded parallel batches preserve all individual explanations`, async t => {
    for (const name of ['localStorage', 'sessionStorage']) {
      const original = Object.getOwnPropertyDescriptor(globalThis, name);
      const getItem = (key: string) => key === 'pasokhbarg_ai_provider' ? provider : key === 'pasokhbarg_custom_provider' ? '{"useServer":true}' : null;
      Object.defineProperty(globalThis, name, { configurable: true, value: { getItem } });
      t.after(() => { if (original) Object.defineProperty(globalThis, name, original); else Reflect.deleteProperty(globalThis, name); });
    }
    const boxes = Array.from({length: 47}, (_, i) => ({ questionNumber: i+1, croppedDataUrl: `image${i+1}` })) as BoundingBoxQuestion[];
    const sizes: number[] = [];
    let active = 0, peak = 0;
    t.mock.method(globalThis, 'fetch', async (_url: string, options: {body: string}) => {
      const images: {data:string}[] = JSON.parse(options.body).payload.imagesBase64;
      sizes.push(images.length);
      peak = Math.max(peak, ++active);
      await new Promise(resolve => setTimeout(resolve, sizes.length === 1 ? 10 : 0));
      active--;
      return Response.json({ assessments: images.map(({data}) => ({ questionNumber: Number(data.slice(5)), reason: data,
        confidence: .9, questionType: 'مفهومی', reasoning: 2, concepts: 3, computation: 1, traps: 2 })) });
    });
    const progress: number[] = [];
    const results = await analyzeQuestionDifficulty(boxes, q => progress.push(q.length));
    assert.equal(peak, 2);
    assert.deepEqual(sizes, [...Array(provider === 'custom' ? 9 : 15).fill(provider === 'custom' ? 5 : 3), 2]);
    assert.equal(progress.at(-1), 47);
    assert.deepEqual(results.map(q => q.reason), boxes.map(b => b.croppedDataUrl));
  });
}
