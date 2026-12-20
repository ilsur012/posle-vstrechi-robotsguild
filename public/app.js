import { EXAMPLE, MAX_TRANSCRIPT_LENGTH } from '/examples.mjs';

const byId = id => document.getElementById(id);
const form = byId('transcript-form');
const transcript = byId('transcript');
const inputMessage = byId('input-message');
const submit = byId('submit');
const example = byId('example');
const counter = byId('counter');
const copy = byId('copy');
const status = byId('status');
const panel = byId('results-panel');
const result = byId('result');
const tasks = byId('tasks');
let currentResult = null;
let loading = false;
let copyTimer;

if (document.documentElement.dataset.demo === 'true') {
  byId('demo-label').hidden = false;
  byId('privacy').hidden = true;
}

function showStatus(message, pending = false) {
  status.textContent = message;
  status.classList.toggle('loading', pending);
}

function showInputMessage(message, invalid = false) {
  inputMessage.textContent = message;
  inputMessage.hidden = !message;
  transcript.setAttribute('aria-invalid', String(invalid));
}

function onTranscriptChanged() {
  const length = transcript.value.trim().length;
  counter.textContent = `${length.toLocaleString('ru-RU')} / ${MAX_TRANSCRIPT_LENGTH.toLocaleString('ru-RU')}`;
  showInputMessage('');
  if (currentResult) {
    currentResult = null;
    result.hidden = true;
    copy.hidden = true;
    showStatus('Текст изменился. Составьте новое резюме.');
  }
}

function setLoading(value) {
  loading = value;
  transcript.readOnly = value;
  submit.disabled = value;
  example.disabled = value;
  panel.setAttribute('aria-busy', String(value));
  submit.textContent = value ? 'Составляем резюме…' : 'Составить резюме';
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showResult(data) {
  currentResult = data;
  byId('summary').textContent = data.summary;
  byId('no-tasks').hidden = data.tasks.length !== 0;
  tasks.replaceChildren();
  for (const task of data.tasks) {
    const row = element('li', '');
    row.append(element('strong', task.action, 'task-title'));
    if (task.owner || task.deadline) {
      const meta = element('div', '', 'task-meta');
      if (task.owner) meta.append(element('span', `Ответственный: ${task.owner}`));
      if (task.deadline) meta.append(element('span', `Срок: ${task.deadline}`));
      row.append(meta);
    }
    if (task.quote) {
      const source = element('details', '', 'task-source');
      source.append(element('summary', 'Фрагмент встречи'), element('p', task.quote));
      row.append(source);
    }
    tasks.append(row);
  }
  result.hidden = false;
  copy.hidden = false;
  showStatus('');
}

transcript.addEventListener('input', onTranscriptChanged);
example.addEventListener('click', () => {
  transcript.value = EXAMPLE;
  onTranscriptChanged();
  transcript.focus();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (loading) return;
  const text = transcript.value.trim();
  if (!text || text.length > MAX_TRANSCRIPT_LENGTH) {
    showInputMessage(text ? 'Сократите текст или разделите встречу на части.' : 'Введите текст встречи.', true);
    transcript.focus();
    return;
  }
  currentResult = null;
  copy.hidden = true;
  result.hidden = true;
  showInputMessage('');
  showStatus('Читаем расшифровку и выделяем задачи…', true);
  setLoading(true);
  try {
    const response = await fetch('/api/summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: text }),
      signal: AbortSignal.timeout(55_000)
    });
    const data = await response.json();
    if (!response.ok) {
      showInputMessage(data.error ?? 'Не удалось составить резюме. Попробуйте ещё раз.');
      showStatus('Обработка не завершилась.');
      return;
    }
    showResult(data);
  } catch {
    showInputMessage('Не удалось получить ответ от сервера. Попробуйте ещё раз.');
    showStatus('Обработка не завершилась.');
  } finally {
    setLoading(false);
  }
});

copy.addEventListener('click', async () => {
  if (!currentResult) return;
  const lines = currentResult.tasks.map(({ action, owner, deadline }) => {
    const fields = [action, owner && `Ответственный: ${owner}`, deadline && `Срок: ${deadline}`];
    return `• ${fields.filter(Boolean).join(' · ')}`;
  });
  const taskText = lines.join('\n') || 'На встрече задачи не обсуждали.';
  try {
    await navigator.clipboard.writeText(`Краткое резюме\n${currentResult.summary}\n\nЗадачи\n${taskText}`);
    copy.textContent = 'Скопировано';
  } catch {
    copy.textContent = 'Копирование недоступно';
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { copy.textContent = 'Копировать'; }, 2000);
});

onTranscriptChanged();
