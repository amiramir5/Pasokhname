import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callCustomProvider, completionUrl, parseProviderResult } from './customProvider';

test('completion URL accepts base and full endpoints without duplicating path', () => {
  assert.equal(completionUrl(' https://example.com/openai/v1/ '), 'https://example.com/openai/v1/chat/completions');
  assert.equal(completionUrl('https://example.com/v1/chat/completions/'), 'https://example.com/v1/chat/completions');
  assert.equal(completionUrl('http://localhost:1234/v1'), 'http://localhost:1234/v1/chat/completions');
});

test('unsafe URL schemes, credentials and query secrets are rejected', () => {
  for (const url of ['http://example.com/v1', 'file:///foo', 'https://user:secret@example.com', 'https://example.com?key=secret', 'https://example.com/#secret']) {
    assert.throws(() => completionUrl(url));
  }
});

test('parses plain and fenced JSON, rejects empty or invalid output', () => {
  assert.deepEqual(parseProviderResult('```json\n{"questions":[]}\n```'), { questions: [] });
  assert.deepEqual(parseProviderResult('{"ok":true}'), { ok: true });
  for (const text of ['null', '[]', 'not json']) assert.throws(() => parseProviderResult(text));
});

test('custom vision request sends chosen model, image and key only to configured endpoint', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://example.com/v1/chat/completions');
    assert.equal((options?.headers as Record<string, string>).Authorization, 'Bearer test-key');
    assert.equal(options?.redirect, 'error');
    const body = JSON.parse(String(options?.body));
    assert.equal(body.model, 'vision-model');
    assert.equal(body.messages[0].content[1].image_url.url, 'data:image/png;base64,YQ==');
    return Response.json({ choices: [{ message: { content: '{"questions":[{"questionNumber":1,"box_2d":[10,20,300,900]}]}' } }] });
  };
  try {
    const result = await callCustomProvider('detect', { imageDataUrl: 'data:image/png;base64,YQ==' }, { baseUrl: 'https://example.com/v1', model: 'vision-model', apiKey: 'test-key' });
    assert.equal(result.questions?.[0].questionNumber, 1);
  } finally { globalThis.fetch = original; }
});

test('HTTP and network failures are actionable without exposing key or raw response', async () => {
  const original = globalThis.fetch;
  const config = { baseUrl: 'https://example.com/v1', model: 'vision', apiKey: 'secret' };
  try {
    globalThis.fetch = async () => new Response('secret', { status: 401 });
    await assert.rejects(callCustomProvider('test', {}, config), /کلید سرویس سفارشی/);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(callCustomProvider('test', {}, config), /CORS/);
  } finally { globalThis.fetch = original; }
});

test('private local mode uses same-origin proxy without sending a key or endpoint', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/ai/custom');
    assert.equal((options?.headers as Record<string, string>).Authorization, undefined);
    assert.deepEqual(JSON.parse(String(options?.body)), { task: 'test', payload: {} });
    return Response.json({ ok: true });
  };
  try {
    assert.deepEqual(await callCustomProvider('test', {}, { baseUrl: '', model: '', apiKey: '', useServer: true }), { ok: true });
  } finally { globalThis.fetch = original; }
});
