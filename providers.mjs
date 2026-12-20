const maxOutputTokens = 3000;
const tokenHarborFreeModel = 'deepseek-v4.1-flash:free';

function chatBody({ model, transcript, instructions }) {
  return {
    model,
    messages: [
      {
        role: 'system',
        content: instructions + '\nВерни один JSON-объект без текста до и после него. Пример JSON: ' +
          '{"summary":"Команда обсудила запуск.","tasks":[{"action":"Проверить форму","owner":"Борис","deadline":null,"quote":"Борис проверит форму."}]}'
      },
      { role: 'user', content: transcript }
    ],
    max_tokens: maxOutputTokens
  };
}

function chatOutput(payload) {
  const choice = payload.choices?.[0];
  const content = choice?.message?.content;
  const fenced = typeof content === 'string' && content.trim().match(/^\x60{3}(?:json)?\s*([\s\S]+?)\s*\x60{3}$/i);
  return {
    refused: choice?.finish_reason === 'content_filter',
    text: choice?.finish_reason === 'stop' && (fenced ? fenced[1] : content)
  };
}

const providers = {
  openai: {
    label: 'OpenAI',
    url: 'https://api.openai.com/v1/responses',
    defaultModel: 'gpt-6.3-astra',
    headers: key => ({ Authorization: 'Bearer ' + key }),
    requestIdHeader: 'x-request-id',
    body: ({ model, transcript, instructions, schema }) => ({
      model,
      instructions,
      input: transcript,
      store: false,
      max_output_tokens: maxOutputTokens,
      text: { format: { type: 'json_schema', name: 'meeting_minutes', strict: true, schema } }
    }),
    output: payload => {
      const blocks = payload.output?.filter(item => item.type === 'message').flatMap(item => item.content) ?? [];
      return {
        refused: blocks.some(block => block?.type === 'refusal'),
        text: payload.status === 'completed' && blocks.find(block => block?.type === 'output_text')?.text
      };
    }
  },
  anthropic: {
    label: 'Anthropic',
    url: 'https://api.anthropic.com/v1/messages',
    defaultModel: 'claude-sonnet-5-5',
    headers: key => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    requestIdHeader: 'request-id',
    body: ({ model, transcript, instructions, schema }) => ({
      model,
      system: instructions,
      messages: [{ role: 'user', content: transcript }],
      max_tokens: maxOutputTokens,
      output_config: { format: { type: 'json_schema', schema } }
    }),
    output: payload => ({
      refused: payload.stop_reason === 'refusal',
      text: payload.stop_reason === 'end_turn' && payload.content?.find(block => block.type === 'text')?.text
    })
  },
  deepseek: {
    label: 'DeepSeek',
    url: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-v4-pro',
    headers: key => ({ Authorization: 'Bearer ' + key }),
    requestIdHeader: 'x-request-id',
    body: input => ({
      ...chatBody(input),
      thinking: { type: 'disabled' },
      response_format: { type: 'json_object' }
    }),
    output: chatOutput
  },
  tokenharbor: {
    label: 'DeepSeek через Token Harbor',
    url: 'https://tokenharbor.ai/v1/chat/completions',
    defaultModel: tokenHarborFreeModel,
    headers: key => ({ Authorization: 'Bearer ' + key }),
    requestIdHeader: 'x-request-id',
    body: chatBody,
    output: chatOutput
  }
};

export function configureModel(env = process.env) {
  const name = env.MODEL_PROVIDER?.trim() || 'openai';
  if (!Object.hasOwn(providers, name)) {
    throw new Error('MODEL_PROVIDER must be openai, anthropic, deepseek or tokenharbor');
  }

  const prefix = name.toUpperCase();
  const provider = providers[name];
  const model = env[prefix + '_MODEL']?.trim() || provider.defaultModel;
  if (name === 'tokenharbor' && model !== tokenHarborFreeModel) {
    throw new Error('Token Harbor accepts only deepseek-v4.1-flash:free in this app');
  }
  return { provider, apiKey: env[prefix + '_API_KEY']?.trim(), model };
}

