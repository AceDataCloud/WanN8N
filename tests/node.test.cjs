const { test } = require('node:test');
const assert = require('node:assert/strict');
const { WanVideo, videoBody, taskResult } = require('../dist/nodes/WanVideo/WanVideo.node.js');
const { AceDataWanVideoApi } = require('../dist/credentials/AceDataWanVideoApi.credentials.js');

const base = {
  resource: 'video', operation: 'create', model: 'wan2.6-t2v',
  prompt: 'A paper sphere rolls across a tabletop', imageUrl: '', referenceVideoUrls: '',
  resolution: '720P', duration: 5, audio: false,
};
function body(parameters) { return videoBody(name => parameters[name] ?? ''); }
function context(parameters, responses = [], continueOnFail = false, credentials = { apiToken: 'test-token' }) {
  const calls = [];
  let next = 0;
  return {
    calls,
    getInputData: () => parameters.map(() => ({ json: {} })),
    getNode: () => ({ name: 'Wan Video', type: '@acedatacloud/n8n-nodes-wan-video.wanVideo', typeVersion: 1, position: [0, 0], parameters: {} }),
    getNodeParameter: (name, index, fallback) => parameters[index][name] ?? fallback,
    getCredentials: async () => credentials,
    continueOnFail: () => continueOnFail,
    helpers: { httpRequestWithAuthentication: async (credential, options) => {
      calls.push({ credential, ...options });
      const response = responses[next++];
      if (response instanceof Error) throw response;
      return response;
    } },
  };
}

const node = new WanVideo();
test('one input submits one asynchronous video task with no retry', async () => {
  const ctx = context([base], [{ task_id: 'video-1', trace_id: 'trace-1', success: true }]);
  const [items] = await node.execute.call(ctx);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].credential, 'aceDataWanVideoApi');
  assert.equal(ctx.calls[0].url, 'https://api.acedata.cloud/wan/videos');
  assert.equal(ctx.calls[0].method, 'POST');
  assert.equal(ctx.calls[0].disableFollowRedirect, true);
  assert.deepEqual(ctx.calls[0].body, {
    model: base.model, action: 'text2video', prompt: base.prompt,
    resolution: '720P', duration: 5, audio: false, async: true,
  });
  assert.deepEqual(items[0], {
    json: { taskId: 'video-1', status: 'submitted', finished: false, successful: null, traceId: 'trace-1' },
    pairedItem: { item: 0 },
  });
});

test('invalid model and image combinations stop before a paid request', async () => {
  const bad = [
    { ...base, model: 'other' },
    { ...base, model: 'wan2.6-i2v', imageUrl: '' },
    { ...base, model: 'wan2.6-r2v', referenceVideoUrls: '' },
    { ...base, prompt: '' },
    { ...base, imageUrl: 'http://example.com/image.jpg' },
    { ...base, model: 'wan2.6-i2v', imageUrl: 'https://user:secret@example.com/image.jpg' },
    { ...base, referenceVideoUrls: 'https://example.com/reference.mp4' },
    { ...base, resolution: '8k' }, { ...base, duration: 6 },
    { ...base, audio: 'yes' },
  ];
  for (const parameters of bad) {
    const ctx = context([parameters]);
    await assert.rejects(node.execute.call(ctx));
    assert.equal(ctx.calls.length, 0);
  }
});

test('image and reference-video models send only their documented inputs', () => {
  const image = body({ ...base, model: 'wan2.6-i2v', imageUrl: 'https://example.com/a.jpg' });
  assert.equal(image.action, 'image2video');
  assert.equal(image.image_url, 'https://example.com/a.jpg');
  const reference = body({ ...base, model: 'wan2.6-r2v', referenceVideoUrls: 'https://example.com/reference.mp4' });
  assert.equal(reference.action, 'image2video');
  assert.deepEqual(reference.reference_video_urls, ['https://example.com/reference.mp4']);
});

const wan3 = { ...base, model: 'wan3.0-video', wan3Duration: 8, wan3Media: {}, wan3Options: {} };
test('Wan 3 text requests omit legacy action and preserve the original task ID', async () => {
  const ctx = context([wan3], [{ task_id: 'wan3-task', trace_id: 'wan3-trace' }]);
  const [items] = await node.execute.call(ctx);
  assert.equal(ctx.calls.length, 1);
  assert.deepEqual(ctx.calls[0].body, {
    model: 'wan3.0-video', prompt: base.prompt, resolution: '720P', duration: 8, audio: false, async: true,
  });
  assert.equal(items[0].json.taskId, 'wan3-task');
  assert.equal(items[0].json.status, 'submitted');
});

test('Wan 3 sends frames and options without legacy fields', () => {
  const result = body({ ...wan3, prompt: '', wan3Duration: -1, audio: true,
    wan3Media: { items: [
      { type: 'first_frame', url: 'https://example.com/first.png' },
      { type: 'last_frame', url: 'https://example.com/last.png' },
    ] },
    wan3Options: { ratio: '16:9', seed: 0, watermark: false },
  });
  assert.deepEqual(result, {
    model: 'wan3.0-video', resolution: '720P', duration: -1, audio: true, async: true,
    media: [
      { type: 'first_frame', url: 'https://example.com/first.png' },
      { type: 'last_frame', url: 'https://example.com/last.png' },
    ],
    ratio: '16:9', seed: 0, watermark: false,
  });
});

test('Wan 3 accepts mixed reference image, video and audio within the public limits', () => {
  const media = [
    { type: 'reference_image', url: 'https://example.com/product.png' },
    { type: 'reference_video', url: 'https://example.com/motion.mp4' },
    { type: 'reference_audio', url: 'https://example.com/rhythm.mp3' },
  ];
  const result = body({ ...wan3, wan3Media: { items: media }, wan3Options: { ratio: '9:16', seed: 2147483647, watermark: true } });
  assert.deepEqual(result.media, media);
  assert.equal(result.ratio, '9:16');
  assert.equal(result.seed, 2147483647);
  assert.equal(result.watermark, true);
});

test('Wan 3 accepts documented boundary values and file or link references', () => {
  for (const [duration, type] of [[2, 'file'], [30, 'link']]) {
    const result = body({ ...wan3, prompt: '', wan3Duration: duration, wan3Media: { items: [
      { type, url: 'https://example.com/fixture' },
    ] } });
    assert.equal(result.duration, duration);
    assert.equal(result.media[0].type, type);
    assert.equal('prompt' in result, false);
  }
  const media = Array.from({ length: 10 }, (_, index) => ({
    type: index < 5 ? 'reference_video' : 'reference_audio', url: `https://example.com/${index}`,
  }));
  assert.equal(body({ ...wan3, wan3Media: { items: media } }).media.length, 10);
});

test('Wan 3 rejects invalid inputs before any paid request', async () => {
  const item = (type, url = 'https://example.com/media') => ({ type, url });
  const tooMany = Array.from({ length: 11 }, () => item('reference_image'));
  const cases = [
    { prompt: '', wan3Media: {} },
    { wan3Duration: 0 }, { wan3Duration: 1 }, { wan3Duration: 31 }, { wan3Duration: 2.5 },
    { wan3Duration: '-1' }, { prompt: 'x'.repeat(20001) },
    { wan3Options: { ratio: '3:2' } }, { wan3Options: { seed: -1 } },
    { wan3Options: { seed: 2147483648 } }, { wan3Options: { seed: 0.1 } },
    { wan3Options: { watermark: 'false' } }, { wan3Options: [] }, { wan3Options: { quality: 'hd' } },
    { wan3Media: { items: tooMany } },
    { wan3Media: { items: [item('first_frame'), item('first_frame')] } },
    { wan3Media: { items: [item('last_frame'), item('last_frame')] } },
    { wan3Media: { items: Array.from({ length: 6 }, () => item('reference_video')) } },
    { wan3Media: { items: Array.from({ length: 6 }, () => item('reference_audio')) } },
    { wan3Media: { items: [item('first_frame'), item('reference_image')] } },
    { wan3Media: { items: [item('last_frame'), item('link')] } },
    { wan3Media: { items: [item('file'), item('link')] } },
    { wan3Media: { items: [item('file'), item('file')] } },
    { wan3Media: { items: [item('invalid')] } },
    { wan3Media: { items: [item('reference_image', ' ')] } },
    { wan3Media: { items: {} } }, { wan3Media: { media: [item('reference_image')] } },
  ];
  for (const change of cases) {
    const ctx = context([{ ...wan3, ...change }]);
    await assert.rejects(node.execute.call(ctx));
    assert.equal(ctx.calls.length, 0, JSON.stringify(change));
  }
});

test('Wan 3 completed task uses the same terminal result contract as Wan 2.6', async () => {
  const ctx = context([{ resource: 'task', operation: 'get', taskId: 'wan3-task' }], [{
    id: 'wan3-task', finished_at: 1769263509.094,
    response: { success: true, task_id: 'wan3-task', data: {
      status: 'succeeded', model: 'wan3.0-video', video_url: 'https://example.com/wan3.mp4',
      usage: { output_video_duration: 8, input_video_duration: 5 },
    } },
  }]);
  const [items] = await node.execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { action: 'retrieve', id: 'wan3-task' });
  assert.equal(items[0].json.status, 'succeeded');
  assert.deepEqual(items[0].json.videoUrls, ['https://example.com/wan3.mp4']);
  assert.equal(items[0].json.data.usage.input_video_duration, 5);
});

test('Get queries the original task and exposes only completed media', async () => {
  const task = { id: 'video-1', finished_at: 1760140800,
    request: { prompt: 'private' }, credential_id: 'private',
    response: { success: true, trace_id: 'trace-1', data: [{ state: 'succeeded', video_url: 'https://example.com/video.mp4', supplier: 'private' }] } };
  const ctx = context([{ resource: 'task', operation: 'get', taskId: 'video-1' }], [task]);
  const [items] = await node.execute.call(ctx);
  assert.deepEqual(ctx.calls[0].body, { action: 'retrieve', id: 'video-1' });
  assert.equal(items[0].json.status, 'succeeded');
  assert.deepEqual(items[0].json.videoUrls, ['https://example.com/video.mp4']);
  assert.equal(items[0].json.data[0].supplier, undefined);
  assert.equal(items[0].json.taskId, 'video-1');
});

test('documented Wan task response returns the completed video URL', async () => {
  const task = {
    id: 'wan-task', finished_at: 1769263509.094,
    request: { prompt: 'private input' }, credential_id: 'private',
    response: { success: true, state: 'completed', task_id: 'wan-task', video_url: 'https://example.com/final.mp4' },
  };
  const ctx = context([{ resource: 'task', operation: 'get', taskId: 'wan-task' }], [task]);
  const [items] = await node.execute.call(ctx);
  assert.equal(items[0].json.status, 'succeeded');
  assert.deepEqual(items[0].json.videoUrls, ['https://example.com/final.mp4']);
  assert.equal(items[0].json.data.video_url, 'https://example.com/final.mp4');
  assert.equal(JSON.stringify(items[0].json).includes('private'), false);
});

test('pending is not complete; failed task does not expose media', () => {
  const pending = taskResult({ id: 'video-1', finished_at: null, response: { success: true, data: [{ state: 'pending' }] } });
  assert.equal(pending.status, 'processing');
  assert.equal(pending.finished, false);
  assert.deepEqual(pending.videoUrls, []);
  const failed = taskResult({ id: 'video-2', finished_at: 1700000000, response: { success: false, data: [{ state: 'failed', video_url: 'https://example.com/bad.mp4' }] } });
  assert.equal(failed.status, 'failed');
  assert.deepEqual(failed.videoUrls, []);
});

test('success needs a numeric finish time and a documented video URL', () => {
  for (const finished_at of [undefined, null, '1700000000', NaN, Infinity]) {
    const result = taskResult({ id: 'a', finished_at, response: { success: true, state: 'completed', video_url: 'https://example.com/preview.mp4' } });
    assert.equal(result.status, 'processing');
    assert.equal(result.finished, false);
    assert.equal(result.data, null);
    assert.deepEqual(result.videoUrls, []);
  }
  const active = taskResult({ id: 'a', finished_at: 1700000000, response: { success: true, data: { status: 'running', video_url: 'https://example.com/preview.mp4' } } });
  assert.equal(active.status, 'processing');
  for (const data of [{}, { thumbnail: { url: 'https://example.com/image.jpg' } }]) {
    const result = taskResult({ id: 'a', finished_at: 1700000000, response: { success: true, state: 'completed', data } });
    assert.equal(result.status, 'failed');
    assert.equal(result.successful, false);
    assert.equal(result.error.code, 'missing_video');
    assert.deepEqual(result.videoUrls, []);
  }
  const failed = taskResult({ id: 'a', response: { error: { code: 'rejected' } } });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error.code, 'task_failed');
});

test('single and batch queries reject different outer or response task IDs', async () => {
  for (const record of [
    { id: 'other', response: { task_id: 'other' } },
    { id: 'expected', response: { task_id: 'other' } },
  ]) {
    const ctx = context([{ resource: 'task', operation: 'get', taskId: 'expected' }], [record]);
    await assert.rejects(node.execute.call(ctx), /different task ID/);
    assert.equal(ctx.calls.length, 1);
  }
  const batch = context([{ resource: 'task', operation: 'getMany', taskIds: 'one,two' }], [
    { items: [{ id: 'one' }, { id: 'other' }] },
  ]);
  await assert.rejects(node.execute.call(batch), /different task ID/);
  const reordered = context([{ resource: 'task', operation: 'getMany', taskIds: 'one,two,three' }], [
    { items: [{ id: 'three' }, { id: 'one' }] },
  ]);
  const [items] = await node.execute.call(reordered);
  assert.deepEqual(items.map(item => item.json.taskId), ['three', 'one']);
  const uuid = 'abcdef12-3456-7890-abcd-ef1234567890';
  const mixedCase = context([{ resource: 'task', operation: 'get', taskId: uuid.toUpperCase() }], [
    { id: uuid, response: { task_id: uuid.toUpperCase() } },
  ]);
  assert.equal((await node.execute.call(mixedCase))[0][0].json.taskId, uuid);
});

test('Get Many uses the task query endpoint without generation', async () => {
  const ctx = context([{ resource: 'task', operation: 'getMany', taskIds: 'video-1,video-2' }], [
    { items: [{ id: 'video-1', finished_at: null }, { id: 'video-2', finished_at: null }] },
  ]);
  const [items] = await node.execute.call(ctx);
  assert.equal(ctx.calls.length, 1);
  assert.equal(ctx.calls[0].url, 'https://api.acedata.cloud/wan/tasks');
  assert.deepEqual(ctx.calls[0].body, { action: 'retrieve_batch', ids: ['video-1', 'video-2'] });
  assert.equal(items.length, 2);
});

test('uncertain transport failure never retries generation', async () => {
  const ctx = context([base, base], [new Error('connection lost'), { task_id: 'video-2' }], true);
  const [items] = await node.execute.call(ctx);
  assert.equal(ctx.calls.length, 2);
  assert.match(items[0].json.error, /request history/i);
  assert.equal(items[1].json.taskId, 'video-2');
});

test('credential is masked and tested on free metadata route', async () => {
  const credential = new AceDataWanVideoApi();
  assert.equal(credential.properties[0].typeOptions.password, true);
  assert.match(credential.authenticate.properties.headers.Authorization, /Bearer/);
  assert.equal(credential.test.request.url, '/openai/models');
  const ctx = context([base], [], false, { apiToken: '' });
  await assert.rejects(node.execute.call(ctx), /credential is required/i);
  assert.equal(ctx.calls.length, 0);
});

test('HappyWan sends editing options and supports 45 seconds', () => {
  const request = body({...wan3, model:'happywan', wan3Duration:45, wan3Options:{ratio:'21:9'}, happywanFormat:'mov', happywanLastFrame:true});
  assert.equal(request.model, 'happywan'); assert.equal(request.duration,45);
  assert.equal(request.output_format,'mov'); assert.equal(request.return_last_frame,true);
  assert.equal(request.ratio,'21:9'); assert.equal(request.async,true);
});

test('Prime uses the selected model and the corresponding family contract', () => {
  for (const [model, duration] of [['happywan-prime', 45], ['wan3.0-video-prime', 30]]) {
    const result = body({...wan3, model, wan3Duration: duration, wan3Options: {}});
    assert.equal(result.model, model); assert.equal(result.duration, duration);
    assert.equal(result.reference_task_type, model === 'happywan-prime' ? 'auto' : undefined);
  }
});
