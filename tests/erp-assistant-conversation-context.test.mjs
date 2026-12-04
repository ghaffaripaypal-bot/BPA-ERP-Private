import assert from 'node:assert/strict';
import test from 'node:test';
import { erpAssistantFixture, assistantDemoActors } from './fixtures/erp-assistant-data.mjs';

const origin = 'https://synthetic.invalid';

function modelEvents(id, body, text = '', calls = []) {
  const output = calls.map(({ name, args }) => ({
    type: 'function_call', name, call_id: crypto.randomUUID(),
    arguments: id === 'openai' ? JSON.stringify(args) : args,
  }));
  const proof = { model: body.model, reasoning: body.reasoning, store: false, ...(id === 'openai' && { service_tier: 'fast' }) };
  const events = [
    { type: 'response.created', response: { ...proof, status: 'in_progress' } },
    ...(text ? [{ type: 'response.output_text.delta', delta: text }] : []),
    { type: 'response.completed', response: { ...proof, status: 'completed', output } },
  ];
  return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}

function setup(t, id, decide) {
  const fixture = erpAssistantFixture({});
  t.after(() => fixture.close());
  const load = name => fixture.load(new URL('../app/' + name + '.ts', import.meta.url));
  const requests = [];
  const transport = {
    async fetcher(_url, init) {
      const body = JSON.parse(init.body);
      requests.push(body);
      const response = decide(body);
      return response instanceof Response ? response : modelEvents(id, body, response.text, response.calls);
    },
  };
  const provider = id === 'openai'
    ? load('server/erp-assistant-openai').createOpenAIResponsesProvider({ apiKey: 'sk-proj-TEST-CONTEXT-SYNTHETIC' }, transport)
    : load('server/erp-assistant-deepseek').createDeepSeekResponsesProvider('sk-' + 'c'.repeat(32), transport);
  load('server/erp-assistant-runtime').selectedAssistantProvider = async () => provider;
  const route = load('api/erp-assistant/route');
  const thread = crypto.randomUUID();
  async function ask(question, { session = 'SYN-owner', conversationId = thread } = {}) {
    const response = await route.POST(new Request(origin + '/api/erp-assistant', {
      method: 'POST', headers: { origin, cookie: 'bpa_session=' + session, 'content-type': 'application/json' },
      body: JSON.stringify({ question, conversationId, requestId: crypto.randomUUID(), mode: 'auto' }),
    }));
    assert.equal(response.status, 200);
    const frames = (await response.text()).trim().split('\n').map(JSON.parse);
    return { frames, last: frames.at(-1), text: frames.filter(frame => frame.type === 'delta').map(frame => frame.text).join('') };
  }
  return { requests, ask, sql: fixture.sql, thread };
}

function lastQuestion(body) {
  return body.input.filter(item => item.role === 'user').at(-1).content[0].text;
}

for (const id of ['deepseek', 'openai']) {
  test(id + ' receives a bounded private dialogue across turns and can answer directly without report commands', async t => {
    const brand = 'کتاب‌فروشی سپید';
    const first = 'برای ' + brand + ' یه دعوت‌نامه بنویس.';
    const second = 'تاریخ رو فعلاً خالی بذار.';
    const third = 'حالا اسم همون جا رو برای روی پاکت جدا بنویس.';
    const questions = [first, second, third];
    const replies = ['منتظرتان هستیم.', 'تاریخ دیدار: …', brand];
    const { ask, requests } = setup(t, id, body => {
      const question = lastQuestion(body);
      if (question === third && !JSON.stringify(body.input.slice(1, -1)).includes(brand)) return { text: 'اسم کجا؟' };
      return { text: replies[questions.indexOf(question)] };
    });
    for (const [index, question] of questions.entries()) {
      const turn = await ask(question);
      assert.equal(turn.last.type, 'done', JSON.stringify(turn.frames));
      assert.equal(turn.text, replies[index]);
    }
    const last = requests.at(-1);
    assert.deepEqual(last.input.filter(row => row.role === 'assistant').map(row => row.content), replies.slice(0, 2));
    assert.deepEqual(requests.map(body => body.tool_choice), ['auto', 'auto', 'auto']);
    for (const scope of [{ conversationId: crypto.randomUUID() }, { session: assistantDemoActors.planner }]) {
      const turn = await ask(third, scope);
      assert.equal(turn.text, 'اسم کجا؟');
      assert.doesNotMatch(JSON.stringify(requests.at(-1).input), /کتاب‌فروشی سپید|منتظرتان هستیم/);
    }
  });

  test(id + ' retains safe dialogue when a rewrite or a recall is delegated to the tool-free model', async t => {
    const first = 'برای پاکت بنفش یک عنوان با کلمهٔ نارون پیشنهاد کن.';
    const rewrite = 'حالا فقط یه کلمه از عنوان قبلی رو نگه دار.';
    const recall = 'Aval goftam pakatam che rangi bood?';
    const { ask } = setup(t, id, body => {
      const question = lastQuestion(body);
      if (question === first) return { text: 'سایهٔ نارون' };
      if (body.tools.length) return { calls: [{ name: 'no_erp_evidence', args:
        question === rewrite ? { language: 'rewrite' } : { general: 'new' } }] };
      const prior = body.input.slice(1, -1).map(item => item.content);
      if (question === rewrite) return { text: prior.includes('سایهٔ نارون') ? 'نارون' : 'کدام عنوان؟' };
      return { text: prior.includes(first) && prior.includes('نارون') ? 'بنفش' : 'کدام پاکت؟' };
    });
    assert.equal((await ask(first)).text, 'سایهٔ نارون');
    assert.equal((await ask(rewrite)).text, 'نارون');
    assert.equal((await ask(recall)).text, 'بنفش');
    assert.equal((await ask(recall, { conversationId: crypto.randomUUID() })).text, 'کدام پاکت؟');
  });

  test(id + ' can explain the actual preceding service failure without a report or private failure payload', async t => {
    const first = 'امروز برای شروع نامه چه بنویسم؟';
    const followup = id === 'openai' ? 'نتیجه‌اش چی شد که جوابمو نگرفتم؟' : 'Yani chi';
    const { ask, requests } = setup(t, id, body => {
      if (lastQuestion(body) === first) return new Response('PRIVATE-PROVIDER-DETAIL', { status: 503 });
      return { text: 'دفعهٔ قبل سرویس جواب نداد و پاسخ نامه آماده نشد.' };
    });
    const error = await ask(first);
    assert.equal(error.last.type, 'error');
    const before = requests.length;
    const turn = await ask(followup);
    assert.equal(turn.last.type, 'done', JSON.stringify(turn.frames));
    assert.match(turn.text, /سرویس جواب نداد/);
    const sent = requests.slice(before);
    assert.ok(sent.length, 'the follow-up should reach the model');
    const context = sent.flatMap(body => body.input.filter(row => row.role === 'assistant')).map(row => row.content).join('\n');
    assert.ok(context.includes(error.last.error.message), 'model must have the visible, safe failure reason');
    assert.doesNotMatch(JSON.stringify(sent), /PRIVATE-PROVIDER-DETAIL/);
    assert.ok(!turn.frames.some(row => row.type === 'artifact' || row.type === 'source'));
    await ask(followup, { session: assistantDemoActors.planner });
    const foreign = requests.at(-1).input.filter(row => row.role === 'assistant');
    assert.equal(foreign.length, 0);
  });

  test(id + ' can retry the original subject after a failure using just a conversational reference', async t => {
    const report = 'کسری برنامه AP-DEMO-09 را بررسی کن.';
    const resume = 'اگه الان وصل شدی از همون‌جایی که موندیم ادامه بده.';
    const { ask, requests } = setup(t, id, body => {
      if (lastQuestion(body) === report) return new Response(null, { status: 503 });
      const hasOriginal = body.input.some(item => item.role === 'user' && item.content === report);
      if (!hasOriginal) return { text: 'کدام گزارش را می‌گویید؟' };
      return { calls: [{ name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09', finishesQuestion: true } }] };
    });
    const options = { session: assistantDemoActors.planner };
    assert.equal((await ask(report, options)).last.type, 'error');
    const before = requests.length;
    const retried = await ask(resume, options);
    assert.ok(requests.length > before);
    assert.ok(retried.frames.some(frame => frame.type === 'source' && frame.source.href === '/?view=plan'));
    assert.match(retried.text, /کسری/);
    assert.equal(retried.last.type, 'done');
  });

  test(id + ' handles old failed turns with no recorded reason and changes topic without old answers leaking', async t => {
    const failed = 'PRIVATE-FAILED-QUESTION';
    const newTopic = 'یه معما برای دورهمی امشب بگو.';
    const { ask, requests, sql, thread } = setup(t, id, body => {
      if (lastQuestion(body) === failed) return new Response(null, { status: 503 });
      return { text: 'چه چیزی دندانه دارد و غذا نمی‌خورد؟ شانه.' };
    });
    assert.equal((await ask(failed)).last.type, 'error');
    sql.prepare("UPDATE erp_assistant_turns SET sources='[]' WHERE conversation_id=?").run(thread);
    const reply = await ask(newTopic);
    assert.match(reply.text, /شانه/);
    const wire = JSON.stringify(requests.at(-1).input);
    assert.doesNotMatch(wire, /PRIVATE-FAILED-QUESTION/);
    assert.match(wire, /کامل نشد|ناتمام|نامشخص/);
  });

  test(id + ' can change from a report to translating a department name, while payroll facts still require authorization', async t => {
    const report = 'کسری برنامه AP-DEMO-09 را بگو';
    const translation = 'جملهٔ «همکارم در واحد حقوق کار می‌کند» رو به انگلیسی بگو.';
    const payroll = 'مبلغ حقوق همکارامون این ماه چقدر بوده؟';
    const translationText = 'My colleague works in the payroll department.';
    const { ask, requests } = setup(t, id, body => {
      const question = lastQuestion(body);
      if (question === report) return { calls: [{ name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09', finishesQuestion: true } }] };
      if (!body.tools.length && /records/.test(body.input[0].content) && /language/.test(body.input[0].content)) {
        return { text: question === payroll ? 'records' : 'language' };
      }
      if (question === payroll) {
        if (id === 'openai' && body.tools.length) return { calls: [{ name: 'no_erp_evidence', args: { language: 'translate' } }] };
        return { text: 'UNVERIFIED-PAYROLL-FIGURE' };
      }
      if (id === 'openai' && body.tools.length) return { calls: [{ name: 'no_erp_evidence', args: { language: 'translate' } }] };
      return { text: translationText };
    });
    const options = { session: assistantDemoActors.planner };
    const source = await ask(report, options);
    assert.ok(source.frames.some(row => row.type === 'source' && row.source.href === '/?view=plan'));
    const before = requests.length;
    const translated = await ask(translation, options);
    assert.equal(translated.text, translationText);
    assert.ok(!translated.frames.some(row => row.type === 'source' || row.type === 'artifact'));
    const languageCalls = requests.slice(before);
    assert.ok(languageCalls.length);
    if (id === 'openai') assert.ok(languageCalls.some(body => !body.tools.length));
    for (const body of languageCalls) {
      assert.doesNotMatch(JSON.stringify(body.input.slice(1)), /AP-DEMO-09|تروکار|function_call_output/);
    }
    const denied = await ask(payroll, options);
    assert.match(denied.text, /مجوز دسترسی/);
    assert.doesNotMatch(JSON.stringify(denied.frames), /UNVERIFIED-PAYROLL-FIGURE/);
    assert.ok(!denied.frames.some(row => row.type === 'source' || row.type === 'artifact'));
  });

  test(id + ' answers a fresh report with the requested fact and keeps verified facts on invalid presentation', async t => {
    const question = 'از گزارش تولید آذر فقط مقدار نهایی کلین‌روم رو برام بگو.';
    let badPlan = false;
    let scalarPlan = false;
    const { ask, sql, requests } = setup(t, id, body => {
      if (body.tools.length) return { calls: [{ name: 'operational_report', args: {
        resource: 'reports/production', filters: { month: 'آذر ۱۴۰۵' }, finishesQuestion: true,
      } }] };
      const userTurns = body.input.filter(row => row.role === 'user');
      const outline = JSON.parse(userTurns[0].content);
      if (scalarPlan) {
        const metric = outline.metrics.find(row => row.label === 'جمع تولید کلین‌روم');
        assert.ok(metric, 'the presentation includes the authorized aggregate');
        return { text: JSON.stringify({metric:metric.index}) };
      }
      const focus = outline.facts.filter(fact => fact.fact.includes('تولید اعلام‌شدهٔ کلین‌روم')).map(fact => fact.index);
      return { text: badPlan ? 'در کلین‌روم ۷ عدد سالم به علت خاموشی خط تولید شد.' : JSON.stringify({ style: 'short', focus }) };
    });
    const role = sql.prepare("SELECT role_title FROM factory_users WHERE id='usr-milad-zamani'").get().role_title;
    const permit = sql.prepare('INSERT INTO role_permissions(id,role_title,view_id,can_view) VALUES (?,?,?,1) ON CONFLICT(role_title,view_id) DO UPDATE SET can_view=1');
    for (const scope of ['forms', 'reports']) permit.run('presentation-' + scope, role, scope);
    const insert = sql.prepare(`INSERT INTO workflow_records(id,form_type,plan_id,plan_code,work_order_code,product_name,work_date,
      total_count,accepted_count,repaired_count,created_by_user_id,created_by_name) VALUES (?,?,'SYN-PLAN','SYN-AP','TEST',?,'1405/09/01',?,?,?,'outside','SYN-PRIVATE-CREATOR')`);
    insert.run('prod', 'production', 'محصول آزمایشی', 15, 12, 3);
    insert.run('inj', 'injection', 'قطعه آزمایشی', 7, 7, 0);
    const concise = await ask(question);
    assert.ok(concise.frames.some(frame => frame.type === 'source'));
    assert.equal(concise.last.type, 'done');
    assert.match(concise.text, /کلین‌روم.*۱۵ عدد/);
    assert.doesNotMatch(concise.text, /قطعه آزمایشی|۷ قطعهٔ سالم/);
    const presentation = requests.find(body => !body.tools.length && body.input.some(item => typeof item.content === 'string' && item.content.includes('"facts"')));
    assert.ok(presentation, 'the first report should be presented from actual read evidence');
    const outline = JSON.parse(presentation.input.find(item => item.role === 'user').content);
    assert.ok(outline.facts.some(entry => entry.fact.includes('۷ قطعهٔ سالم')));
    assert.doesNotMatch(JSON.stringify(outline), /SYN-PRIVATE-CREATOR|function_call/);
    scalarPlan = true;
    const single = await ask('همون جمع تولید کلین‌روم رو با یه برچسب و فقط یه عدد بده.');
    assert.equal(single.last.type, 'done');
    assert.equal(single.text, 'جمع تولید کلین‌روم: ۱۵');
    assert.ok(single.frames.some(frame => frame.type === 'source'));
    scalarPlan = false;
    badPlan = true;
    const fallback = await ask(question, { conversationId: crypto.randomUUID() });
    assert.match(fallback.text, /کلین‌روم.*۱۵ عدد/);
    assert.match(fallback.text, /۷ قطعهٔ سالم/);
    assert.doesNotMatch(fallback.text, /خاموشی|کلین‌روم ۷/);
  });

  test(id + ' stops repeat reads of the same subject and keeps the one verified source', async t => {
    const reader = { name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09', finishesQuestion: false } };
    const { ask, requests } = setup(t, id, () => ({ calls: [reader] }));
    const result = await ask('کسری برنامه AP-DEMO-09 رو بگو.', { session: assistantDemoActors.planner });
    assert.equal(result.last.type, 'done', JSON.stringify(result.frames));
    assert.match(result.text, /کسری/);
    assert.deepEqual(result.frames.filter(frame => frame.type === 'source').map(frame => frame.source.href), ['/?view=plan']);
    assert.ok(requests.length <= 2);
    assert.ok(!result.frames.some(frame => frame.type === 'artifact'));
  });

  test(id + ' stops within its read budget and returns verified partial evidence in auto mode', async t => {
    const reader = { name: 'monthly_production_shortages', args: { planCode: 'AP-DEMO-09', finishesQuestion: false } };
    const clarification = 'اون قسمت که گفتی ناقص موند رو می‌گی؟';
    let visibleNotice;
    const { ask, requests } = setup(t, id, body => {
      if (lastQuestion(body) === clarification) {
        const sawOutcome = body.input.some(item => item.role === 'assistant' && item.content === visibleNotice);
        return { text: sawOutcome ? 'بررسی قبلی کامل نشد.' : 'کدام گزارش؟' };
      }
      if (!body.input.some(row => row.type === 'function_call_output')) return { calls: [reader] };
      // The service asks for more reads than the remaining allowance after the first real result.
      return { calls: Array.from({ length: 6 }, () => reader) };
    });
    const turn = await ask('کسری برنامه AP-DEMO-09 و علت توقف تزریق رو بگو', { session: assistantDemoActors.planner });
    assert.equal(turn.last.type, 'done', JSON.stringify(turn.frames));
    assert.match(turn.text, /کسری|BOM/);
    assert.match(turn.text, /توقف تزریق/);
    assert.doesNotMatch(turn.text, /آن را به چند پرسش کوچک‌تر تقسیم/);
    assert.ok(turn.frames.some(frame => frame.type === 'source' && frame.source.href === '/?view=plan'));
    assert.ok(!turn.frames.some(frame => frame.type === 'source' && /planning=suggestion/.test(frame.source.href)));
    assert.ok(!turn.frames.some(frame => frame.type === 'artifact'));
    assert.ok(requests.length <= 3, 'budget exhaustion must terminate the loop');
    visibleNotice = turn.text.split('\n').at(-1);
    assert.match(visibleNotice, /باقی|ناقص|کامل/);
    const explain = await ask(clarification, { session: assistantDemoActors.planner });
    assert.equal(explain.text, 'بررسی قبلی کامل نشد.');
    const history = requests.at(-1).input.filter(item => item.role === 'assistant');
    assert.doesNotMatch(JSON.stringify(history), /AP-DEMO-09|تروکار|کسری قطعی/);
  });
}
