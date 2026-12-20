import test from 'node:test';
import assert from 'node:assert/strict';
import { rehearse } from '../demo.mjs';
import { summarize, validateResult } from '../model.mjs';
import { configureModel } from '../providers.mjs';

const exact = 'Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму.';
const oneDeadline = 'Команда согласовала запуск на понедельник. Лена пришлёт обновлённый прайс до четверга. Дима проверит страницу оплаты.';
const result = rehearse(exact);
const content = JSON.stringify(result);
const signal = new AbortController().signal;

const fixtures = [
  {
    name: 'openai',
    url: 'https://api.openai.com/v1/responses',
    check: (body, headers) => {
      assert.equal(body.input, exact);
      assert.equal(body.text.format.strict, true);
      assert.equal(body.store, false);
      assert.equal(headers.Authorization, 'Bearer offline-fixture');
    },
    idHeader: 'x-request-id', payload: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: content }] }] }
  },
  {
    name: 'anthropic',
    url: 'https://api.anthropic.com/v1/messages',
    check: (body, headers) => {
      assert.equal(body.messages[0].content, exact);
      assert.equal(body.output_config.format.type, 'json_schema');
      assert.equal(headers['x-api-key'], 'offline-fixture');
      assert.equal(headers['anthropic-version'], '2023-06-01');
    },
    idHeader: 'request-id', payload: { stop_reason: 'end_turn', content: [{ type: 'text', text: content }] }
  },
  {
    name: 'deepseek',
    url: 'https://api.deepseek.com/chat/completions',
    check: (body, headers) => {
      assert.equal(body.messages[1].content, exact);
      assert.equal(body.response_format.type, 'json_object');
      assert.match(body.messages[0].content, /JSON/);
      assert.equal(headers.Authorization, 'Bearer offline-fixture');
    },
    idHeader: 'x-request-id', payload: { choices: [{ finish_reason: 'stop', message: { content } }] }
  },
  {
    name: 'tokenharbor',
    url: 'https://tokenharbor.ai/v1/chat/completions',
    check: (body, headers) => {
      assert.equal(body.model, 'deepseek-v4.1-flash:free');
      assert.equal(body.messages[1].content, exact);
      assert.equal(body.models, undefined);
      assert.match(body.messages[0].content, /JSON/);
      assert.equal(headers.Authorization, 'Bearer offline-fixture');
    },
    idHeader: 'x-request-id',
    payload: { choices: [{ finish_reason: 'stop', message: { content: '\x60\x60\x60json\n' + content + '\n\x60\x60\x60' } }] }
  }
];

for (const fixture of fixtures) {
  test(fixture.name + ' builds the documented request and parses a simulated response', async context => {
    const config = configureModel({
      MODEL_PROVIDER: fixture.name,
      [fixture.name.toUpperCase() + '_API_KEY']: 'offline-fixture'
    });
    const completed = context.mock.method(console, 'info', () => {});
    let checked = false;
    const parsed = await summarize(exact, {
      ...config, signal,
      request: async (target, options) => {
        assert.equal(target, fixture.url);
        assert.equal(options.method, 'POST');
        assert.equal(options.redirect, 'error');
        const body = JSON.parse(options.body);
        assert.equal(body.model, config.model);
        fixture.check(body, options.headers);
        checked = true;
        return Response.json(
          { ...fixture.payload, model: config.model, id: 'offline-response-fixture' },
          { headers: { [fixture.idHeader]: 'offline-request-fixture' } }
        );
      }
    });
    assert.ok(checked);
    assert.deepEqual(parsed, result);
    assert.deepEqual(completed.mock.calls[0].arguments, ['Model summary completed', {
      provider: config.provider.label,
      model: config.model,
      requestId: 'offline-request-fixture',
      responseId: 'offline-response-fixture'
    }]);
  });
}

test('rehearsal distinguishes the release from a task deadline', () => {
  assert.match(result.summary, /в пятницу/);
  assert.deepEqual(result.tasks.map(task => [task.owner, task.deadline]), [['Аня', null], ['Борис', null]]);
  assert.deepEqual(rehearse(oneDeadline).tasks.map(task => [task.owner, task.deadline]), [['Лена', 'до четверга'], ['Дима', null]]);
});

test('server strips a deadline missing from the quoted task', () => {
  const valid = validateResult({ ...result, tasks: [{ ...result.tasks[0], deadline: 'в пятницу' }] }, exact);
  assert.equal(valid.tasks[0].deadline, null);
});

test('a broad quote cannot supply another task’s deadline or owner', () => {
  for (const quote of [exact, 'Аня подготовит макет, Борис проверит форму.']) {
    const { tasks: [task] } = validateResult({
      ...result, tasks: [{ action: 'Подготовить макет', owner: 'Борис', deadline: 'в пятницу', quote }]
    }, exact);
    assert.equal(task.owner, null);
    assert.equal(task.deadline, null);
    assert.equal(task.quote, quote);
  }
});

test('a specific task quote retains its named owner and deadline', () => {
  const quote = 'Борис: Проверю форму заявки до среды.';
  const { tasks: [task] } = validateResult({
    summary: 'Показ в пятницу.',
    tasks: [{ action: 'Проверить форму заявки', owner: 'Борис', deadline: 'до среды', quote }]
  }, 'Показ в пятницу.\n' + quote);
  assert.equal(task.owner, 'Борис');
  assert.equal(task.deadline, 'до среды');
});

test('quota error surfaces a retryable failure, and missing keys do not call the API', async () => {
  const config = configureModel({ OPENAI_API_KEY: 'offline-fixture' });
  await assert.rejects(() => summarize(exact, {
    ...config, signal, request: async () => Response.json({}, { status: 429 })
  }), { status: 503 });
  await assert.rejects(() => summarize(exact, {
    ...configureModel({}), signal, request: async () => { throw new Error('Unexpected request'); }
  }), { status: 503 });
});



test('Token Harbor rejects a paid model and stops after a quota refusal', async () => {
  assert.throws(() => configureModel({
    MODEL_PROVIDER: 'tokenharbor',
    TOKENHARBOR_MODEL: 'deepseek-v4.1-flash'
  }), /only deepseek-v4\.1-flash:free/);

  const config = configureModel({ MODEL_PROVIDER: 'tokenharbor', TOKENHARBOR_API_KEY: 'offline-fixture' });
  let calls = 0;
  await assert.rejects(() => summarize(exact, {
    ...config, signal, request: async (target, options) => {
      calls += 1;
      assert.equal(target, 'https://tokenharbor.ai/v1/chat/completions');
      assert.equal(JSON.parse(options.body).model, 'deepseek-v4.1-flash:free');
      return Response.json({}, { status: 429 });
    }
  }), { status: 503 });
  assert.equal(calls, 1);
});
