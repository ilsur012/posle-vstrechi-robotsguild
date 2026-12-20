import { EXAMPLE } from './examples.mjs';
import { SummaryError } from './model.mjs';

const acceptanceExample = 'Договорились выпустить первую версию в пятницу. Аня подготовит макет, Борис проверит форму.';
const oneDeadlineExample = 'Команда согласовала запуск на понедельник. Лена пришлёт обновлённый прайс до четверга. Дима проверит страницу оплаты.';
const noTasksExample = 'Мы посмотрели цифры за ноябрь и обсудили отзывы клиентов. Новых решений и задач не было.';

const examples = new Map([
  [EXAMPLE, {
    summary: 'Команда покажет первую версию клиенту в пятницу. Обсуждение аналитики перенесли на следующую встречу.',
    tasks: [
      { action: 'Подготовить макет главной страницы', owner: 'Аня', deadline: null, quote: 'Аня: Я подготовлю макет главной страницы.' },
      { action: 'Проверить форму заявки', owner: 'Борис', deadline: 'до среды', quote: 'Борис: Проверю форму заявки до среды.' },
      { action: 'Согласовать текст письма для клиента', owner: null, deadline: null, quote: 'Ещё нужно согласовать текст письма для клиента.' }
    ]
  }],
  [acceptanceExample, {
    summary: 'Команда договорилась выпустить первую версию в пятницу.',
    tasks: [
      { action: 'Подготовить макет', owner: 'Аня', deadline: null, quote: 'Аня подготовит макет' },
      { action: 'Проверить форму', owner: 'Борис', deadline: null, quote: 'Борис проверит форму.' }
    ]
  }],
  [oneDeadlineExample, {
    summary: 'Команда согласовала запуск на понедельник.',
    tasks: [
      { action: 'Прислать обновлённый прайс', owner: 'Лена', deadline: 'до четверга', quote: 'Лена пришлёт обновлённый прайс до четверга.' },
      { action: 'Проверить страницу оплаты', owner: 'Дима', deadline: null, quote: 'Дима проверит страницу оплаты.' }
    ]
  }],
  [noTasksExample, {
    summary: 'Команда посмотрела ноябрьские показатели и обсудила отзывы клиентов.',
    tasks: []
  }]
]);

export function rehearse(transcript) {
  const result = examples.get(transcript);
  if (!result) {
    throw new SummaryError(422, 'В режиме репетиции доступен готовый пример. Нажмите «Вставить пример» и повторите.');
  }
  return result;
}
