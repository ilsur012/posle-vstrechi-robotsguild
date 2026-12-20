import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { MAX_TRANSCRIPT_LENGTH } from './examples.mjs';
import { summarize, SummaryError } from './model.mjs';
import { configureModel } from './providers.mjs';

const demo = process.argv.includes('--demo');
const rehearse = demo ? (await import('./demo.mjs')).rehearse : null;
const modelConfig = demo ? null : configureModel();
const maxBodyBytes = 120_000;
const dailyRequestLimit = Number(process.env.DAILY_REQUEST_LIMIT ?? 30);
if (!Number.isSafeInteger(dailyRequestLimit) || dailyRequestLimit < 1) {
  throw new Error('DAILY_REQUEST_LIMIT must be a positive integer');
}
const port = Number(process.env.PORT ?? 3000);
const host = demo ? '127.0.0.1' : process.env.HOST ?? '127.0.0.1';

const staticPages = new Map([
  ['/', ['./public/index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['./public/styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['./public/app.js', 'text/javascript; charset=utf-8']],
  ['/examples.mjs', ['./examples.mjs', 'text/javascript; charset=utf-8']]
]);
for (const [url, [path, contentType]] of staticPages) {
  let content = await readFile(new URL(path, import.meta.url), 'utf8');
  if (url === '/') content = content.replace('data-demo="false"', `data-demo="${demo}"`);
  if (url === '/' && modelConfig) content = content.replace('модели OpenAI', 'модели ' + modelConfig.provider.label);
  staticPages.set(url, [content, contentType]);
}

let active = 0;
let requestDay = '';
let requestsToday = 0;

function reserveModelRequest() {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== requestDay) {
    requestDay = day;
    requestsToday = 0;
  }
  if (requestsToday >= dailyRequestLimit || active >= 3) {
    throw new SummaryError(429, 'Достигнут лимит запросов. Попробуйте позже.');
  }
  active += 1;
  requestsToday += 1;
}

function send(response, status, type, body) {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(body);
}

async function readTranscript(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new SummaryError(415, 'Ожидался запрос в формате JSON.');
  }
  const chunks = [];
  let size = 0;
  // Keep the connection available long enough to send the 413 response.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      request.resume();
      throw new SummaryError(413, 'Текст слишком длинный. Разделите встречу на части.');
    }
    chunks.push(chunk);
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new SummaryError(400, 'Не удалось прочитать запрос. Попробуйте ещё раз.');
  }
  const transcript = typeof payload?.transcript === 'string' ? payload.transcript.trim() : '';
  if (!transcript) throw new SummaryError(400, 'Введите текст встречи.');
  if (transcript.length > MAX_TRANSCRIPT_LENGTH) {
    throw new SummaryError(413, 'Текст слишком длинный. Разделите встречу на части.');
  }
  return transcript;
}

async function createSummary(transcript, signal) {
  if (demo) {
    await delay(700, undefined, { signal });
    return rehearse(transcript);
  }
  if (!modelConfig.apiKey) return summarize(transcript, { ...modelConfig, signal });
  reserveModelRequest();
  try {
    return await summarize(transcript, { ...modelConfig, signal });
  } finally {
    active -= 1;
  }
}

const server = createServer({ requestTimeout: 15_000 }, async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const path = request.url?.split('?')[0];

  if (request.method === 'GET' && staticPages.has(path)) {
    const [content, type] = staticPages.get(path);
    send(response, 200, type, content);
    return;
  }
  if (request.method !== 'POST' || path !== '/api/summary') {
    send(response, 404, 'text/plain; charset=utf-8', 'Страница не найдена.');
    return;
  }

  const controller = new AbortController();
  response.once('close', () => controller.abort());
  const sendJson = (status, data) => send(response, status, 'application/json; charset=utf-8', JSON.stringify(data));
  try {
    const transcript = await readTranscript(request);
    const result = await createSummary(transcript, controller.signal);
    if (!response.destroyed) sendJson(200, result);
  } catch (error) {
    if (response.destroyed) return;
    if (error instanceof SummaryError) {
      sendJson(error.status, { error: error.message });
      return;
    }
    console.error('Summary failed', error.name);
    sendJson(500, { error: 'Не удалось составить резюме. Попробуйте ещё раз.' });
  }
});

server.listen(port, host, () => {
  console.log(`После встречи — http://${host}:${server.address().port}${demo ? ' (репетиция)' : ''}`);
});
