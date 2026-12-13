import { NodeConnectionTypes, NodeOperationError, OperationalError, UserError } from 'n8n-workflow';
import type { IDataObject, IExecuteFunctions, INodeExecutionData, INodeProperties, INodeType, INodeTypeDescription } from 'n8n-workflow';

const models = [
  'wan2.6-t2v', 'wan2.6-i2v', 'wan2.6-i2v-flash', 'wan2.6-r2v',
  'wan3.0-video', 'happywan', 'happywan-prime', 'wan3.0-video-prime',
];
const happyWanModels = ['happywan', 'happywan-prime'];
const allInOneModels = [...happyWanModels, 'wan3.0-video', 'wan3.0-video-prime'];
const resolutions = ['480P', '720P', '1080P'];
const wan3MediaTypes = [
  'first_frame', 'last_frame', 'reference_image', 'reference_video', 'reference_audio', 'file', 'link',
];
const wan3Ratios = ['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16'];
const privateFields = new Set([
  'request', 'request_body', 'user_id', 'actor_user_id', 'credential_id',
  'authorization_id', 'application_id', 'api_key', 'api_token', 'token',
  'credential', 'credentials', 'access_token', 'refresh_token', 'authorization',
  'headers', 'supplier', 'supplier_id', 'provider_route', 'upstream',
  'upstream_model', 'actual_model', 'secret',
]);

const properties: INodeProperties[] = [
  {
    displayName: 'Resource', name: 'resource', type: 'options', default: 'video', noDataExpression: true,
    options: [{ name: 'Task', value: 'task' }, { name: 'Video', value: 'video' }],
  },
  {
    displayName: 'Operation', name: 'operation', type: 'options', default: 'create', noDataExpression: true,
    displayOptions: { show: { resource: ['video'] } },
    options: [{ name: 'Create', value: 'create', action: 'Create a video', description: 'Submit one paid video generation task' }],
  },
  {
    displayName: 'Operation', name: 'operation', type: 'options', default: 'get', noDataExpression: true,
    displayOptions: { show: { resource: ['task'] } },
    options: [
      { name: 'Get', value: 'get', action: 'Get a task', description: 'Query one existing task' },
      { name: 'Get Many', value: 'getMany', action: 'Get many tasks', description: 'Query up to 50 existing task IDs' },
    ],
  },
  {
    displayName: 'Model', name: 'model', type: 'options', default: 'wan2.6-t2v',
    displayOptions: { show: { resource: ['video'] } },
    options: [
      { name: 'Wan 2.6 Text to Video', value: models[0] },
      { name: 'Wan 2.6 Image to Video', value: models[1] },
      { name: 'Wan 2.6 Image to Video Flash', value: models[2] },
      { name: 'Wan 2.6 Reference Video', value: models[3] },
      { name: 'HappyWan Prime', value: 'happywan-prime' },
      { name: 'Wan 3 Prime', value: 'wan3.0-video-prime' },
      { name: 'HappyWan Standard', value: 'happywan' },
      { name: 'Wan 3.0 Video', value: models[4] },
    ],
    description: 'The model determines the current price and supported input modes',
  },
  {
    displayName: 'Prompt', name: 'prompt', type: 'string', default: '',
    typeOptions: { rows: 4 }, displayOptions: { show: { resource: ['video'] } },
    description: 'Describe the video; Wan 3.0 also accepts media without a prompt',
  },
  {
    displayName: 'Image URL', name: 'imageUrl', type: 'string', default: '',
    displayOptions: { show: { resource: ['video'], model: [models[0], models[1], models[2], models[3]] } },
    description: 'Public HTTPS first-frame image; required for image-to-video models',
  },
  {
    displayName: 'Reference Video URLs', name: 'referenceVideoUrls', type: 'string', default: '',
    displayOptions: { show: { resource: ['video'], model: [models[0], models[1], models[2], models[3]] } },
    description: 'One or two public HTTPS reference videos, separated by commas or new lines; required for reference-video model',
  },
  {
    displayName: 'Media', name: 'wan3Media', type: 'fixedCollection', default: {},
    placeholder: 'Add Media', typeOptions: { multipleValues: true },
    displayOptions: { show: { resource: ['video'], model: allInOneModels } },
    description: 'Up to 10 Wan 3.0 or 70 HappyWan media inputs. Do not mix first or last frames with reference media, files, or links.',
    options: [{
      displayName: 'Media Item', name: 'items', values: [
        {
          displayName: 'Type', name: 'type', type: 'options', default: 'reference_image',
          options: [
            { name: 'File', value: 'file' }, { name: 'First Frame', value: 'first_frame' },
            { name: 'Last Frame', value: 'last_frame' }, { name: 'Link', value: 'link' },
            { name: 'Reference Audio', value: 'reference_audio' }, { name: 'Reference Image', value: 'reference_image' },
            { name: 'Reference Video', value: 'reference_video' },
          ],
        },
        { displayName: 'URL', name: 'url', type: 'string', default: '', required: true,
          description: 'A media reference accessible to the Wan API' },
      ],
    }],
  },
  {
    displayName: 'Resolution', name: 'resolution', type: 'options', default: '720P',
    displayOptions: { show: { resource: ['video'] } },
    options: [
      { name: '480P', value: '480P' }, { name: '720P', value: '720P' }, { name: '1080P', value: '1080P' },
    ],
    description: 'Output resolution and price tier',
  },
  {
    displayName: 'Duration (Seconds)', name: 'duration', type: 'options', default: 5,
    displayOptions: { show: { resource: ['video'], model: [models[0], models[1], models[2], models[3]] } },
    options: [{ name: '5', value: 5 }, { name: '10', value: 10 }, { name: '15', value: 15 }],
    description: 'Video duration; price changes with duration',
  },
  {
    displayName: 'Duration (Seconds)', name: 'wan3Duration', type: 'number', default: 5,
    displayOptions: { show: { resource: ['video'], model: allInOneModels } },
    typeOptions: { minValue: -1, maxValue: 45, numberPrecision: 0 },
    description: 'Wan 3.0 supports 2–30 seconds and HappyWan 2–45 seconds, or -1 for smart duration. Price depends on actual duration.',
  },
  {
    displayName: 'Audio', name: 'audio', type: 'boolean', default: false,
    displayOptions: { show: { resource: ['video'] } },
    description: 'Whether to generate audio with the video; pricing depends on the selected model',
  },
  {
    displayName: 'Options', name: 'wan3Options', type: 'collection', default: {}, placeholder: 'Add Option',
    displayOptions: { show: { resource: ['video'], model: allInOneModels } },
    options: [
      {
        displayName: 'Aspect Ratio', name: 'ratio', type: 'options', default: 'adaptive',
        options: [
          { name: '1:1', value: '1:1' }, { name: '16:9', value: '16:9' },
          { name: '21:9 (HappyWan)', value: '21:9' }, { name: '3:4', value: '3:4' }, { name: '4:3', value: '4:3' },
          { name: '9:16', value: '9:16' }, { name: 'Adaptive', value: 'adaptive' },
        ],
      },
      {
        displayName: 'Seed', name: 'seed', type: 'number', default: 0,
        typeOptions: { minValue: 0, maxValue: 2147483647, numberPrecision: 0 },
        description: 'Random seed from 0 to 2147483647',
      },
      { displayName: 'Watermark', name: 'watermark', type: 'boolean', default: false,
        description: 'Whether to add a watermark' },
    ],
  },
  {
    displayName: 'HappyWan Mode', name: 'happywanMode', type: 'options', default: 'auto',
    displayOptions: { show: { resource: ['video'], model: happyWanModels } },
    options: [{name:'Auto',value:'auto'}, {name:'Edit',value:'edit'}, {name:'Extend',value:'extend'}, {name:'Reference',value:'reference'}],
  },
  {
    displayName: 'Output Format', name: 'happywanFormat', type: 'options', default: 'mp4',
    displayOptions: { show: { resource: ['video'], model: happyWanModels } },
    options: [{name:'MOV',value:'mov'}, {name:'MP4',value:'mp4'}],
  },
  {
    displayName: 'Return Last Frame', name: 'happywanLastFrame', type: 'boolean', default: false,
    displayOptions: { show: { resource: ['video'], model: happyWanModels } },
    description: 'Whether to return the last frame of the generated video',
  },
  {
    displayName: 'Task ID', name: 'taskId', type: 'string', default: '', required: true,
    displayOptions: { show: { resource: ['task'], operation: ['get'] } },
    description: 'The task ID returned by Create',
  },
  {
    displayName: 'Task IDs', name: 'taskIds', type: 'string', default: '', required: true,
    displayOptions: { show: { resource: ['task'], operation: ['getMany'] } },
    description: 'One to 50 existing task IDs, separated by commas or new lines',
  },
];

function object(value: unknown): IDataObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as IDataObject : {};
}

function text(value: unknown, label: string, maximum: number): string {
  if (typeof value !== 'string' || value.length > maximum)
    throw new UserError(`${label} must be at most ${maximum} characters`);
  return value.trim();
}

function requiredText(value: unknown, label: string, maximum: number): string {
  const result = text(value, label, maximum);
  if (!result) throw new UserError(`${label} is required`);
  return result;
}

function publicUrl(value: string): string {
  if (!URL.canParse(value)) throw new UserError('Each image URL must be public HTTPS');
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password)
    throw new UserError('Each image URL must be public HTTPS without embedded credentials');
  return parsed.toString();
}

function referenceVideos(value: unknown): string[] {
  const urls = text(value, 'Reference Video URLs', 8192).split(/[,\n]/).map(v => v.trim()).filter(Boolean);
  if (urls.length > 2) throw new UserError('Provide at most two reference videos');
  return urls.map(publicUrl);
}

function taskIds(value: unknown): string[] {
  const ids = requiredText(value, 'Task IDs', 4096).split(/[,\n]/).map(v => v.trim()).filter(Boolean);
  if (ids.length < 1 || ids.length > 50) throw new UserError('Provide one to 50 task IDs');
  return ids.map(id => requiredText(id, 'Task ID', 128));
}

function sameTaskId(left: string, right: string): boolean {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  return uuid.test(left) && uuid.test(right) ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function wan3Media(value: unknown, happyWan: boolean): IDataObject[] {
  if (value === '' || value == null) return [];
  if (typeof value !== 'object' || Array.isArray(value)) throw new UserError('Media must be a list of items');
  const collection = object(value);
  if (Object.keys(collection).some(key => key !== 'items')) throw new UserError('Media must use the listed items');
  const items = collection.items ?? [];
  if (!Array.isArray(items) || items.length > (happyWan ? 70 : 10)) throw new UserError('Too many media items for the selected model');
  const media = items.map(item => {
    const data = object(item);
    if (typeof data.type !== 'string' || !wan3MediaTypes.includes(data.type))
      throw new UserError('Select a supported media type');
    if (typeof data.url !== 'string' || !data.url.trim()) throw new UserError('Each media item requires a URL');
    return { type: data.type, url: data.url.trim() };
  });
  const count = (type: string): number => media.filter(item => item.type === type).length;
  if (count('first_frame') > 1 || count('last_frame') > 1)
    throw new UserError('Provide at most one first frame and one last frame');
  if (happyWan && (count('file') || count('link') || count('reference_image') > 50)) throw new UserError('HappyWan accepts up to 50 reference images and supports no files or links');
  if (count('reference_video') > (happyWan ? 10 : 5) || count('reference_audio') > (happyWan ? 10 : 5))
    throw new UserError('Too many reference video or audio items');
  if (count('file') > 1 || count('link') > 1 || (count('file') && count('link')))
    throw new UserError('Provide at most one file or one link, not both');
  const frameMode = count('first_frame') + count('last_frame') > 0;
  const referenceMode = media.some(item => item.type.startsWith('reference_') || item.type === 'file' || item.type === 'link');
  if (frameMode && referenceMode) throw new UserError('Frames cannot be mixed with reference media, files, or links');
  return media;
}

function wan3Body(get: (name: string) => unknown, model: string): IDataObject {
  const happyWan = happyWanModels.includes(model);
  const prompt = text(get('prompt'), 'Prompt', happyWan ? 25000 : 20000);
  const media = wan3Media(get('wan3Media'), happyWan);
  if (!prompt && !media.length) throw new UserError('Provide a prompt or at least one media item');
  const resolution = requiredText(get('resolution'), 'Resolution', 10);
  if (!resolutions.includes(resolution)) throw new UserError('Select a supported resolution');
  const duration = get('wan3Duration');
  if (typeof duration !== 'number' || !Number.isInteger(duration) || (duration !== -1 && (duration < 2 || duration > (happyWan ? 45 : 30))))
    throw new UserError('Duration exceeds the selected model range or is not -1 or a valid integer');
  const audio = get('audio');
  if (typeof audio !== 'boolean') throw new UserError('Audio must be true or false');
  const optionValue = get('wan3Options');
  if (optionValue !== '' && optionValue != null && (typeof optionValue !== 'object' || Array.isArray(optionValue)))
    throw new UserError('Options must be an object');
  const options = object(optionValue);
  if (Object.keys(options).some(key => !['ratio', 'seed', 'watermark'].includes(key)))
    throw new UserError('Select supported Wan 3.0 options');
  const body: IDataObject = { model, resolution, duration, audio, async: true };
  if (prompt) body.prompt = prompt;
  if (media.length) body.media = media;
  if (options.ratio !== undefined) {
    if (typeof options.ratio !== 'string' || !(wan3Ratios.includes(options.ratio) || (happyWan && options.ratio === '21:9')))
      throw new UserError('Select a supported aspect ratio');
    body.ratio = options.ratio;
  }
  if (options.seed !== undefined) {
    if (happyWan) throw new UserError('HappyWan does not support seed');
    if (typeof options.seed !== 'number' || !Number.isInteger(options.seed) || options.seed < 0 || options.seed > 2147483647)
      throw new UserError('Seed must be an integer from 0 to 2147483647');
    body.seed = options.seed;
  }
  if (options.watermark !== undefined) {
    if (typeof options.watermark !== 'boolean') throw new UserError('Watermark must be true or false');
    body.watermark = options.watermark;
  }
  if (happyWan) {
    const mode = get('happywanMode') || 'auto';
    const format = get('happywanFormat') || 'mp4';
    if (typeof mode !== 'string' || !['auto','reference','edit','extend'].includes(mode)) throw new UserError('Unsupported HappyWan mode');
    if (format !== 'mp4' && format !== 'mov') throw new UserError('Select MP4 or MOV');
    body.reference_task_type = mode;
    body.output_format = format;
    body.return_last_frame = get('happywanLastFrame') === true;
  }
  return body;
}

export function videoBody(get: (name: string) => unknown): IDataObject {
  const model = requiredText(get('model'), 'Model', 80);
  if (!models.includes(model)) throw new UserError('Select a supported Wan Video model');
  if (allInOneModels.includes(model)) return wan3Body(get, model);
  const prompt = requiredText(get('prompt'), 'Prompt', 4000);
  const image = text(get('imageUrl'), 'Image URL', 2048);
  const references = referenceVideos(get('referenceVideoUrls'));
  if ((model === models[1] || model === models[2]) && !image)
    throw new UserError('Image-to-video models require Image URL');
  if ((model === models[0] || model === models[3]) && image)
    throw new UserError('Image URL is only for image-to-video models');
  if (model === models[3] && references.length === 0)
    throw new UserError('Reference-video model requires Reference Video URLs');
  if (model !== models[3] && references.length)
    throw new UserError('Reference Video URLs are only for the reference-video model');
  const resolution = requiredText(get('resolution'), 'Resolution', 10);
  if (!resolutions.includes(resolution)) throw new UserError('Select a supported resolution');
  const duration = get('duration');
  if (duration !== 5 && duration !== 10 && duration !== 15)
    throw new UserError('Select a supported 5, 10 or 15 second duration');
  const audio = get('audio');
  if (typeof audio !== 'boolean') throw new UserError('Audio must be true or false');
  const action = model === models[0] ? 'text2video' : 'image2video';
  const body: IDataObject = { model, action, prompt, resolution, duration, audio, async: true };
  if (image) body.image_url = publicUrl(image);
  if (references.length) body.reference_video_urls = references;
  return body;
}

function publicData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(publicData);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !privateFields.has(key.toLowerCase())
      && !/(^internal(?:_|$)|supplier|upstream|(?:^|_)secret(?:_|$))/i.test(key))
    .map(([key, item]) => [key, publicData(item)]));
}

function videoUrls(value: unknown): string[] {
  const found: string[] = [];
  function walk(node: unknown): void {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    for (const [key, item] of Object.entries(node)) {
      if (key === 'video_url' && typeof item === 'string' && item.startsWith('https://'))
        found.push(item);
      else if (item && typeof item === 'object') walk(item);
    }
  }
  walk(value);
  return [...new Set(found)];
}

export function taskResult(record: IDataObject): IDataObject {
  const response = object(record.response);
  const data = publicData(response.data ?? response.content ?? record.data ?? record.content ?? response);
  const items = Array.isArray(data) ? data : [data];
  const states = [record.state, record.status, response.state, response.status,
    ...items.flatMap(item => [object(item).state, object(item).status])]
    .filter((state): state is string => typeof state === 'string' && state.length > 0)
    .map(state => state.toLowerCase());
  const active = states.some(state => ['pending', 'queued', 'running', 'processing', 'in_progress', 'submitted'].includes(state));
  const error = response.error ?? record.error;
  const hasError = error !== null && typeof error === 'object' ? Object.keys(error).length > 0 : Boolean(error);
  const hasFinishedAt = typeof record.finished_at === 'number' && Number.isFinite(record.finished_at);
  const failed = hasError || states.some(state => ['failed', 'error', 'cancelled', 'canceled', 'rejected'].includes(state))
    || (hasFinishedAt && (response.success === false || record.success === false));
  const successSignal = response.success === true || record.success === true
    || states.some(state => ['succeeded', 'success', 'completed', 'complete', 'succeed', 'finished'].includes(state));
  const urls = videoUrls([data, publicData(response)]);
  const terminal = hasFinishedAt && !failed && !active && successSignal;
  const missingVideo = terminal && urls.length === 0;
  const complete = terminal && !missingVideo;
  return {
    taskId: record.id ?? record.task_id ?? '',
    status: failed || missingVideo ? 'failed' : complete ? 'succeeded' : 'processing',
    finished: failed || missingVideo || complete,
    successful: failed || missingVideo ? false : complete ? true : null,
    videoUrls: complete ? urls : [],
    data: complete ? data as IDataObject | IDataObject[] | null : null,
    error: missingVideo
      ? { code: 'missing_video', message: 'The completed task did not return a video URL.' }
      : failed ? { code: 'task_failed', message: 'The task failed; inspect its task or trace ID.' } : null,
    traceId: record.trace_id ?? response.trace_id ?? null,
    cost: publicData(response.cost ?? null) as IDataObject | null,
  };
}

function requestFailure(error: unknown): OperationalError {
  const value = error && typeof error === 'object' ? error as {
    httpCode?: unknown; statusCode?: unknown; response?: { statusCode?: unknown; status?: unknown };
  } : {};
  const code = String(value.httpCode ?? value.statusCode ?? value.response?.statusCode ?? value.response?.status ?? '');
  const status = /^\d{3}$/.test(code) ? code : '';
  return new OperationalError(status
    ? `Ace Data Cloud returned HTTP ${status}. Check the original task or request history before retrying.`
    : 'The Wan Video request did not complete. Check task or request history before retrying; generation may have been charged.');
}

async function request(context: IExecuteFunctions, endpoint: string, body: IDataObject): Promise<IDataObject> {
  let result: unknown;
  try {
    result = await context.helpers.httpRequestWithAuthentication.call(context, 'aceDataWanVideoApi', {
      method: 'POST', url: `https://api.acedata.cloud${endpoint}`, body,
      json: true, disableFollowRedirect: true, timeout: 60000,
    });
  } catch (error) { throw requestFailure(error); }
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new OperationalError('The service returned an unexpected response');
  const value = object(result);
  if (value.success === false || value.error)
    throw new OperationalError('The service rejected the request. Inspect its task or trace ID.');
  return value;
}

export class WanVideo implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Wan Video', name: 'wanVideo',
    icon: { light: 'file:icon.png', dark: 'file:icon.dark.png' },
    group: ['transform'], version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: 'Generate a Wan video and retrieve the same task until it finishes',
    defaults: { name: 'Wan Video' },
    inputs: [NodeConnectionTypes.Main], outputs: [NodeConnectionTypes.Main],
    usableAsTool: true, credentials: [{ name: 'aceDataWanVideoApi', required: true }], properties,
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const output: INodeExecutionData[] = [];
    for (let index = 0; index < this.getInputData().length; index++) {
      try {
        let hasToken = false;
        try {
          const credentials = await this.getCredentials('aceDataWanVideoApi');
          hasToken = typeof credentials.apiToken === 'string' && Boolean(credentials.apiToken.trim());
        } catch { /* n8n did not provide a credential. */ }
        if (!hasToken)
          throw new NodeOperationError(this.getNode(), 'A Wan Video credential is required.');

        const resource = this.getNodeParameter('resource', index) as string;
        const operation = this.getNodeParameter('operation', index) as string;
        if (resource === 'task') {
          let requestedIds: string[];
          let body: IDataObject;
          if (operation === 'get') {
            requestedIds = [requiredText(this.getNodeParameter('taskId', index), 'Task ID', 128)];
            body = { action: 'retrieve', id: requestedIds[0] };
          } else if (operation === 'getMany') {
            requestedIds = taskIds(this.getNodeParameter('taskIds', index));
            body = { action: 'retrieve_batch', ids: requestedIds };
          } else throw new UserError('Select a supported task operation');
          const result = await request(this, '/wan/tasks', body);
          const records = operation === 'getMany' ? result.items : [result];
          if (!Array.isArray(records)) throw new OperationalError('The service returned an unexpected task list');
          for (const item of records) {
            const record = object(item);
            const id = record.id ?? record.task_id;
            if (typeof id !== 'string' || !id.trim()) throw new OperationalError('The task was not found');
            const resultId = object(record.response).task_id;
            if (!requestedIds.some(requested => sameTaskId(requested, id))
              || (resultId != null && (typeof resultId !== 'string' || !sameTaskId(id, resultId))))
              throw new OperationalError('The service returned a different task ID');
            output.push({ json: taskResult(record), pairedItem: { item: index } });
          }
          continue;
        }
        if (resource !== 'video' || operation !== 'create')
          throw new UserError('Select a supported Wan Video operation');
        const body = videoBody(name => this.getNodeParameter(name, index, ''));
        const result = await request(this, '/wan/videos', body);
        const taskId = result.task_id ?? object(result.task).id;
        if (typeof taskId !== 'string' || !taskId)
          throw new OperationalError('The service did not return a task ID; inspect request history before retrying');
        output.push({
          json: { taskId, status: 'submitted', finished: false, successful: null, traceId: result.trace_id ?? null },
          pairedItem: { item: index },
        });
      } catch (error) {
        if (!this.continueOnFail())
          throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: index });
        output.push({ json: { error: (error as Error).message }, pairedItem: { item: index } });
      }
    }
    return [output];
  }
}
