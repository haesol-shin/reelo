import { API_BASE, createProject, createVideo, getCsrfToken, newIdempotencyKey } from '@/shared/api/client';
import type { components } from '@/shared/api/generated/openapi';

import { MAX_TEXT_ATTACHMENTS, type Deployment } from './attachments';
import { ConceptApiError, ORIGIN_PATHS, type ConceptApi, type ConceptApplyResult, type ConceptStartInput } from './api';
import { STORY_BEATS } from './types';
import type {
  Attachment,
  ConceptCatalog,
  ConceptDocument,
  ConceptJob,
  ConceptReference,
  ConceptResult,
  Origin,
  PinnedRef,
  Plan,
  Settings,
  SetOp,
  StyleManifest,
  Target,
} from './types';

type Video = components['schemas']['Video'];
type VideoView = components['schemas']['VideoView'];
type ServerJob = components['schemas']['Job'];
type ServerPlan = components['schemas']['ChangePlan'];
type CatalogKind = 'art_style' | 'template' | 'font';

interface CatalogList {
  items: { id: string; revision: string }[];
  next_cursor: string | null;
}

interface Problem {
  code?: string;
  message_key?: string;
  max_bytes?: number;
}

const NO_TARGET = { scene_id: null, pointer: null } as const;
const POLL_MS = 400;
const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz';

/** Settings objects that the server changes as one value, never member by member. */
const WHOLE_VALUES = new Set([
  '/format/layout',
  STORY_BEATS,
  '/visual/art_style',
  '/visual/character',
  '/audio/voice',
  '/audio/bgm',
  '/caption/font_id',
  '/caption/typing_sound',
  '/caption/extra',
  '/extra_instructions',
]);

/** A TypeID the server accepts for a new material: `m_` and a UUIDv7 in base 32. */
export function newMaterialId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let stamp = BigInt(Date.now());
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(stamp & 0xffn);
    stamp >>= 8n;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }
  let text = '';
  for (let index = 0; index < 26; index += 1) {
    text = CROCKFORD[Number(value & 31n)] + text;
    value >>= 5n;
  }
  return `m_${text}`;
}

/** The code, the reason and the limit a failed job carries in its error detail. */
function failureOf(error: ServerJob['error']): NonNullable<ConceptJob['failure']> {
  if (error === null) return { code: 'internal' };
  const { reason, max_ms, max_bytes } = error.detail;
  const limit = max_ms ?? max_bytes;
  return {
    code: error.code,
    reason: typeof reason === 'string' ? reason : undefined,
    limit: typeof limit === 'number' ? limit : undefined,
  };
}

function conceptCode(code: string | undefined): string {
  if (code === 'stale_revision') return 'revision_conflict';
  return code ?? 'internal';
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method === 'POST') {
    const token = getCsrfToken();
    if (token === null) {
      throw new ConceptApiError('unauthenticated', 401, 'the session token is missing');
    }
    if (!(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = token;
    headers['Idempotency-Key'] = newIdempotencyKey();
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch (error) {
    throw new ConceptApiError('offline', 0, String(error));
  }
  const text = await response.text();
  let payload: unknown = null;
  if (text !== '') {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    const problem = (payload ?? {}) as Problem;
    throw new ConceptApiError(conceptCode(problem.code), response.status, problem.message_key ?? '', {
      limit: typeof problem.max_bytes === 'number' ? problem.max_bytes : undefined,
    });
  }
  return payload as T;
}

function encode(id: string): string {
  return encodeURIComponent(id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function localized(language: 'ko' | 'en', ko: string, en: string): string {
  return language === 'ko' ? ko : en;
}

/** The most specific stored origin that covers `path`, as the server resolves it. */
function coveringOrigin(origins: Record<string, Origin>, path: string): Origin {
  let found: Origin = 'default';
  let length = -1;
  for (const [key, origin] of Object.entries(origins)) {
    if ((path === key || path.startsWith(`${key}/`)) && key.length > length) {
      found = origin;
      length = key.length;
    }
  }
  return found;
}

function toSettings(settings: Settings): Settings {
  const origins: Record<string, Origin> = { ...settings.origins };
  for (const path of ORIGIN_PATHS) {
    origins[path] = coveringOrigin(settings.origins, path);
  }
  return { ...settings, origins };
}

function toDocument(video: Video): ConceptDocument {
  return {
    id: video.id,
    projectId: video.project_id,
    revision: video.revision,
    topic: video.topic,
    confirmed: video.stage !== 'draft',
    settings: toSettings(video.settings),
    attachments: toAttachments(video),
    reference: toReference(video),
  };
}

function toReference(video: Video): ConceptReference | null {
  const reference = video.reference;
  const look = reference?.style;
  return reference == null || look == null
    ? null
    : { id: reference.id, palette: [...look.palette], frames: look.frames.length };
}

function toAttachments(video: Video): Attachment[] {
  return video.material.map((material) => ({
    id: material.id,
    kind: 'text',
    name: material.text.slice(0, 24),
    text: material.text,
    state: 'ready',
  }));
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** The story card's pointer: choosing it again changes only who chose it. */
const CARD_ID = '/format/card_id';

/** One set op for each settings value the user changed, with the origin the screen holds. */
function settingsOps(server: Settings, local: Settings): SetOp[] {
  const ops: SetOp[] = [];
  const push = (prefix: string, after: unknown): void => {
    const origin = local.origins[prefix] ?? coveringOrigin(local.origins, prefix);
    ops.push({
      op: 'set',
      path: `/settings${prefix}`,
      value: after,
      origin: origin === 'default' || (prefix === STORY_BEATS && after === null) ? 'user' : origin,
    });
  };
  const walk = (prefix: string, before: unknown, after: unknown): void => {
    if (isRecord(before) && isRecord(after) && !WHOLE_VALUES.has(prefix)) {
      for (const key of Object.keys(after)) {
        if (prefix === '' && key === 'origins') continue;
        walk(`${prefix}/${key}`, before[key], after[key]);
      }
      return;
    }
    if (sameValue(before, after)) {
      // The same card picked again still moves the card's origin to the user.
      if (prefix === CARD_ID && after !== null && local.origins[CARD_ID] === 'user'
        && coveringOrigin(server.origins, CARD_ID) !== 'user') {
        push(prefix, after);
      }
      return;
    }
    push(prefix, after);
  };
  walk('', server, local);
  return ops;
}

function toPlan(plan: ServerPlan): Plan {
  const ops = plan.ops.flatMap((op) =>
    op.op === 'set' && op.path.startsWith('/settings/')
      ? [{ ...op, path: op.path.slice('/settings'.length) }]
      : [],
  );
  return { ...plan, ops };
}

function toKind(kind: ServerJob['kind']): ConceptJob['kind'] {
  return kind === 'style' || kind === 'reference' || kind === 'bgm_upload' ? kind : 'chat';
}

function toState(state: ServerJob['state']): ConceptJob['state'] {
  if (state === 'queued' || state === 'running' || state === 'succeeded') return state;
  return state === 'cancelling' ? 'running' : 'failed';
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Composite {
  videoId: string;
  parts: string[];
  notes: string[];
}

/**
 * The concept screen over the running server. Settings travel as direct change
 * plans against the newest revision, a text material is added to the ones the
 * video already holds, and a reference or a message is a job the store polls.
 */
export class HttpConceptApi implements ConceptApi {
  private readonly composites = new Map<string, Composite>();
  private sequence = 0;

  async deployment(): Promise<Deployment> {
    const runtime = await call<{ deployment: Deployment }>('GET', '/runtime');
    return runtime.deployment;
  }

  async catalog(): Promise<ConceptCatalog> {
    const [styles, layouts, fonts] = await Promise.all([
      this.list('art_style'),
      this.list('template'),
      this.list('font'),
    ]);
    return {
      styles: await Promise.all(
        styles.map(async (ref) => ({
          ref,
          manifest: await call<StyleManifest>('GET', `/catalog/art_style/${encode(ref.id)}`),
        })),
      ),
      layouts: await Promise.all(
        layouts.map(async (ref) => {
          const manifest = await call<{ dialog_box?: boolean }>('GET', `/catalog/template/${encode(ref.id)}`);
          return { ref, dialogBox: manifest.dialog_box === true };
        }),
      ),
      fonts,
    };
  }

  async create(input: ConceptStartInput): Promise<ConceptDocument> {
    let video: Video;
    if (input.videoId === undefined) {
      const project = await createProject({ language: input.language ?? 'ko' });
      video = await createVideo(project.id);
    } else {
      video = await this.head(input.videoId);
    }
    const ops: unknown[] = [];
    if (video.topic !== input.topic) {
      ops.push({ op: 'set', path: '/topic', value: input.topic, origin: 'user' });
    }
    // The first screen's card is the user's pick; the draft fills what the card owns.
    if (input.cardId !== undefined && input.cardId !== null) {
      ops.push({ op: 'set', path: `/settings${CARD_ID}`, value: input.cardId, origin: 'user' });
    }
    if (input.duration !== undefined && input.duration !== video.settings.target_duration_s) {
      ops.push({ op: 'set', path: '/settings/target_duration_s', value: input.duration, origin: 'user' });
    }
    const texts = (input.attachments ?? []).filter((attachment) => attachment.kind === 'text');
    if (texts.length > 0) {
      ops.push(this.materialOp(video, texts));
    }
    if (ops.length > 0) {
      await this.change(video, ops);
    }
    return toDocument(await this.head(video.id));
  }

  async load(videoId: string): Promise<ConceptDocument> {
    return toDocument(await this.head(videoId));
  }

  async save(videoId: string, settings: Settings): Promise<ConceptDocument> {
    const video = await this.head(videoId);
    const ops = settingsOps(video.settings, settings);
    if (ops.length > 0) {
      await this.change(video, ops);
      return toDocument(await this.head(videoId));
    }
    return toDocument(video);
  }

  private async scriptMatchesStory(video: Video): Promise<boolean> {
    if (video.script === null || video.scene_order.length === 0) return false;
    const custom = video.settings.format.story_beats;
    const scenes = video.scene_order.map((id) => video.scenes[id]);
    if (custom != null) {
      const labels = new Map(custom.map(({ beat_id, label }) => [beat_id, label]));
      if (scenes.some((scene) => labels.get(scene.beat_id ?? '') !== scene.beat_label)) return false;
    }
    const expected = custom ?? (await call<components['schemas']['StoryStructure']>(
      'GET', `/catalog/story_structure/${encode(video.settings.format.story_structure)}`,
    )).beats;
    const order = scenes.map((scene) => scene.beat_id)
      .filter((id, index, ids) => index === 0 || id !== ids[index - 1]);
    if (custom == null && video.script.source === 'user') {
      const positions = order.map((id) => expected.findIndex((beat) => beat.beat_id === id));
      return positions.every((index, position) => index >= 0 && (position === 0 || index > positions[position - 1]));
    }
    return order.length === expected.length && expected.every((beat, index) => beat.beat_id === order[index]);
  }

  private async rebuildDraft(video: Video): Promise<number> {
    const root = `/videos/${encode(video.id)}`;
    let job = await call<ServerJob>('POST', `${root}/script`, { base_revision: video.revision });
    while (job.state === 'queued' || job.state === 'running' || job.state === 'cancelling') {
      await sleep(POLL_MS);
      job = await call<ServerJob>('GET', `/jobs/${encode(job.id)}`);
    }
    const result = job.result;
    if (job.state !== 'succeeded' || result == null) {
      throw new ConceptApiError('script_invalid', 422, 'Could not rebuild the draft');
    }
    if (result.status === 'applied' && typeof result.applied_revision === 'number') {
      return result.applied_revision;
    }
    if (result.status === 'proposed' && typeof result.change_id === 'string') {
      const applied = await call<Video>('POST', `/changes/${encode(result.change_id)}/apply`, {
        base_revision: video.revision,
      });
      return applied.revision;
    }
    throw new ConceptApiError('revision_conflict', 409, 'The script change is stale');
  }

  async confirm(videoId: string, baseRevision: number): Promise<ConceptDocument & { scriptRebuilt: boolean }> {
    const head = await this.head(videoId);
    if (head.revision !== baseRevision) {
      throw new ConceptApiError('revision_conflict', 409, 'The concept changed on the server');
    }
    const beats = head.settings.format.story_beats;
    if (beats != null && beats.length > head.settings.format.scene_count &&
        ['user', 'preset', 'reference'].includes(coveringOrigin(head.settings.origins, '/format/scene_count'))) {
      throw new ConceptApiError('story_beat_scene_count', 422, 'Each story beat needs a scene');
    }
    const scriptRebuilt = head.stage === 'draft' && !(await this.scriptMatchesStory(head));
    const revision = scriptRebuilt ? await this.rebuildDraft(head) : baseRevision;
    const video = await call<Video>('POST', `/videos/${encode(videoId)}/concept/confirm`, {
      base_revision: revision,
    });
    return { ...toDocument(video), scriptRebuilt };
  }

  async message(videoId: string, text: string, attachments: Attachment[], target?: Target): Promise<ConceptJob> {
    const texts = attachments.filter((attachment) => attachment.kind === 'text');
    const references = attachments.filter(
      (attachment) => attachment.kind === 'reference' || attachment.kind === 'link',
    );
    const music = attachments.filter((attachment) => attachment.kind === 'bgm');
    const notes: string[] = [];
    let video = await this.head(videoId);
    const language = video.settings.language;

    if (texts.length > 0) {
      const known = new Set(video.material.map((material) => material.text));
      const fresh = texts.filter((attachment) => !known.has(attachment.text ?? ''));
      if (video.material.length + fresh.length > MAX_TEXT_ATTACHMENTS) {
        throw new ConceptApiError('material_limit', 422, 'At most five text materials');
      }
      if (fresh.length > 0) {
        await this.change(video, [this.materialOp(video, fresh)]);
        video = await this.head(videoId);
      }
      notes.push(
        localized(
          language,
          `글 재료 ${texts.length}개를 영상에 더했어요.`,
          `Added ${texts.length} text material${texts.length === 1 ? '' : 's'}.`,
        ),
      );
    }

    const parts: string[] = [];
    for (const attachment of music) {
      parts.push((await this.uploadMusic(video.project_id, attachment)).id);
    }
    for (const attachment of references) {
      const current = await this.head(videoId);
      parts.push((await this.submitSource(current, attachment)).id);
    }
    if (text.trim() !== '') {
      const current = await this.head(videoId);
      const job = await call<ServerJob>('POST', `/videos/${encode(videoId)}/messages`, {
        base_revision: current.revision,
        text,
        target: target ?? NO_TARGET,
      });
      parts.push(job.id);
    }

    if (parts.length === 1 && notes.length === 0) {
      return this.readJob(parts[0]);
    }
    this.sequence += 1;
    const id = `local_${this.sequence}`;
    this.composites.set(id, { videoId, parts, notes });
    return this.readComposite(id);
  }

  async submitStyle(
    videoId: string, prompt: string, attachment?: Attachment, onReferenceJob?: (job: ConceptJob) => void,
    useReference = false,
  ): Promise<ConceptJob> {
    if (attachment !== undefined) {
      let source = await this.submitReference(videoId, attachment);
      onReferenceJob?.(source);
      while (source.state === 'queued' || source.state === 'running') {
        try {
          source = await this.getJob(source.id);
        } catch (error) {
          onReferenceJob?.({ id: source.id, kind: source.kind, state: 'failed' });
          throw error;
        }
        onReferenceJob?.(source);
      }
      if (source.state !== 'succeeded') {
        const failure = source.failure;
        throw new ConceptApiError(failure?.code ?? 'internal', 500, 'The reference could not be analyzed', failure);
      }
    }
    const video = await this.head(videoId);
    const job = await call<ServerJob>('POST', '/styles', {
      video_id: videoId,
      base_revision: video.revision,
      base_style: video.settings.visual.art_style,
      instruction: prompt,
      use_reference: attachment !== undefined || useReference,
    });
    return this.toJob(job);
  }

  async submitReference(videoId: string, attachment: Attachment): Promise<ConceptJob> {
    if (attachment.kind !== 'reference' && attachment.kind !== 'link') {
      throw new ConceptApiError('validation_failed', 400, 'A reference file or link is required');
    }
    const video = await this.head(videoId);
    return this.toJob(await this.submitSource(video, attachment));
  }

  async getJob(jobId: string): Promise<ConceptJob> {
    await sleep(POLL_MS);
    return this.composites.has(jobId) ? this.readComposite(jobId) : this.readJob(jobId);
  }

  async applyPlan(videoId: string, planId: string, baseRevision: number): Promise<ConceptApplyResult> {
    await call<Video>('POST', `/changes/${encode(planId)}/apply`, { base_revision: baseRevision });
    const [document, plan] = await Promise.all([this.load(videoId), this.plan(planId)]);
    return { document, plan };
  }

  async rejectPlan(_videoId: string, planId: string): Promise<Plan> {
    return toPlan(await call<ServerPlan>('POST', `/changes/${encode(planId)}/reject`));
  }

  private async head(videoId: string): Promise<Video> {
    return (await call<VideoView>('GET', `/videos/${encode(videoId)}`)).video;
  }

  private async plan(changeId: string): Promise<Plan> {
    return toPlan(await call<ServerPlan>('GET', `/changes/${encode(changeId)}`));
  }

  private async list(kind: CatalogKind): Promise<PinnedRef[]> {
    const refs: PinnedRef[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`;
      const page: CatalogList = await call<CatalogList>('GET', `/catalog/${kind}${query}`);
      refs.push(...page.items.map((item) => ({ id: item.id, revision: item.revision })));
      cursor = page.next_cursor;
    } while (cursor !== null);
    return refs;
  }

  /** A direct plan against the video as read; one that asks to be confirmed is applied. */
  private async change(video: Video, ops: unknown[]): Promise<void> {
    const plan = await call<ServerPlan>('POST', `/videos/${encode(video.id)}/changes`, {
      base_revision: video.revision,
      source: 'direct',
      target: NO_TARGET,
      ops,
    });
    if (plan.status === 'proposed') {
      await call<Video>('POST', `/changes/${encode(plan.id)}/apply`, { base_revision: video.revision });
    }
  }

  private materialOp(video: Video, added: readonly Attachment[]): unknown {
    return {
      op: 'set',
      path: '/material',
      value: [
        ...video.material,
        ...added.map((attachment) => ({ id: newMaterialId(), text: attachment.text ?? '' })),
      ],
      origin: 'user',
    };
  }

  private submitSource(video: Video, attachment: Attachment): Promise<ServerJob> {
    if (attachment.kind === 'link' && attachment.url !== undefined) {
      return call<ServerJob>('POST', `/videos/${encode(video.id)}/references/link`, {
        base_revision: video.revision,
        url: attachment.url,
      });
    }
    if (attachment.file === undefined) {
      throw new ConceptApiError('validation_failed', 400, 'The reference has no file or link');
    }
    const form = new FormData();
    form.set('base_revision', String(video.revision));
    form.set('file', attachment.file, attachment.file.name);
    return call<ServerJob>('POST', `/videos/${encode(video.id)}/references`, form);
  }

  private uploadMusic(projectId: string, attachment: Attachment): Promise<ServerJob> {
    if (attachment.file === undefined) {
      throw new ConceptApiError('validation_failed', 400, 'The music has no file');
    }
    const form = new FormData();
    form.set('project_id', projectId);
    form.set('file', attachment.file, attachment.file.name);
    return call<ServerJob>('POST', '/bgm/uploads', form);
  }

  private async readJob(jobId: string): Promise<ConceptJob> {
    return this.toJob(await call<ServerJob>('GET', `/jobs/${encode(jobId)}`));
  }

  private async toJob(job: ServerJob): Promise<ConceptJob> {
    const base = { id: job.id, kind: toKind(job.kind), state: toState(job.state) };
    if (base.state === 'succeeded') {
      return { ...base, result: await this.toResult(job) };
    }
    if (base.state === 'failed') {
      return { ...base, failure: failureOf(job.error) };
    }
    if (job.kind === 'reference' && base.state === 'running') {
      const stage = job.stages.at(-1);
      if (stage?.stage === 'ref_fetch' && stage.state === 'running') {
        if (job.progress.waiting_on === 'download') return { ...base, referencePhase: 'receiving' };
      } else if (stage !== undefined) {
        return { ...base, referencePhase: 'analyzing' };
      }
    }
    return base;
  }

  private async toResult(job: ServerJob): Promise<ConceptResult> {
    const result = job.result ?? {};
    const changeId = typeof result.change_id === 'string' ? result.change_id : null;
    const video = job.video_id === null ? null : await this.head(job.video_id);
    const plan = changeId === null ? null : await this.plan(changeId);
    return {
      plan,
      notes: plan?.notes ?? strings(result.notes),
      unsupported: plan?.unsupported ?? strings(result.unsupported),
      ...(video === null ? {} : {
        revision: video.revision, attachments: toAttachments(video), reference: toReference(video),
      }),
    };
  }

  private async readComposite(id: string): Promise<ConceptJob> {
    const entry = this.composites.get(id);
    if (entry === undefined) {
      throw new ConceptApiError('not_found', 404, 'Unknown job');
    }
    const parts = await Promise.all(entry.parts.map((partId) => this.readJob(partId)));
    const kind = parts[0]?.kind ?? 'chat';
    if (parts.some((part) => part.state === 'queued' || part.state === 'running')) {
      const referencePhase = parts.some((part) => part.referencePhase === 'receiving')
        ? 'receiving' : parts.find((part) => part.referencePhase !== undefined)?.referencePhase;
      return { id, kind, state: 'running', ...(referencePhase === undefined ? {} : { referencePhase }) };
    }
    const failed = parts.find((part) => part.state === 'failed');
    if (failed !== undefined) return { id, kind, state: 'failed', failure: failed.failure };
    const results = parts.flatMap((part) => (part.result === undefined ? [] : [part.result]));
    const video = await this.head(entry.videoId);
    const merged: ConceptResult = {
      plan: results.find((result) => result.plan !== null)?.plan ?? null,
      notes: [...entry.notes, ...results.flatMap((result) => result.notes)],
      unsupported: results.flatMap((result) => result.unsupported),
      revision: video.revision,
      attachments: toAttachments(video),
      reference: toReference(video),
    };
    return {
      id,
      kind,
      state: 'succeeded',
      result: merged,
    };
  }
}

export function createHttpConceptApi(): HttpConceptApi {
  return new HttpConceptApi();
}
