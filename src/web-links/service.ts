import { titleRequestUrl } from './network-policy';
import { normalizeWebTitle } from './format';

export interface TitleResponse {
  status: number;
  headers: Record<string, string>;
  arrayBuffer: ArrayBuffer;
  text: string;
}

export interface TitleServiceOptions {
  timeoutMs: number;
  concurrency: number;
  maxResponseBytes: number;
  cacheEntries: number;
  cacheTtlMs: number;
}

const DEFAULTS: TitleServiceOptions = {
  timeoutMs: 10_000, concurrency: 3, maxResponseBytes: 2 * 1024 * 1024,
  cacheEntries: 256, cacheTtlMs: 30 * 60_000
};

interface Job {
  url: string;
  promise: Promise<string | null>;
  resolve: (value: string | null) => void;
  settled: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

/** Slots follow the underlying request, not the caller's timeout. The
 * Obsidian request API cannot abort a request. If every occupied slot
 * has timed out, fail queued callers instead of waiting indefinitely. */
export class WebTitleService {
  private readonly options: TitleServiceOptions;
  private readonly pending = new Map<string, Job>();
  private readonly active = new Set<Job>();
  private readonly queue: Job[] = [];
  private readonly cache = new Map<string, { title: string; expires: number }>();
  private disposed = false;

  constructor(private request: (url: string) => Promise<TitleResponse>,
    private extract: (html: string) => string | null,
    options: Partial<TitleServiceOptions> = {},
    private now: () => number = Date.now) {
    this.options = { ...DEFAULTS, ...options };
    if (Object.values(this.options).some(value => !Number.isSafeInteger(value) || value <= 0))
      throw new Error('Invalid web title service limits');
  }

  getTitle(value: string, fresh = false): Promise<string | null> {
    const url = titleRequestUrl(value);
    if (!url || this.disposed) return Promise.resolve(null);
    const existing = this.pending.get(url);
    if (existing) return existing.promise;
    const cached = this.cache.get(url);
    if (cached) {
      this.cache.delete(url);
      if (cached.expires > this.now()) {
        this.cache.set(url, cached);
        if (!fresh) return Promise.resolve(cached.title);
      }
    }
    if (this.allSlotsStalled()) return Promise.resolve(null);
    let resolve!: Job['resolve'];
    const promise = new Promise<string | null>(done => { resolve = done; });
    const job: Job = { url, promise, resolve, settled: false };
    this.pending.set(url, job);
    this.queue.push(job);
    this.pump();
    return promise;
  }

  private allSlotsStalled(): boolean {
    return this.active.size >= this.options.concurrency &&
      [...this.active].every(job => job.settled);
  }

  private settle(job: Job, title: string | null): void {
    if (job.settled) return;
    job.settled = true;
    if (job.timer !== undefined) clearTimeout(job.timer);
    job.resolve(title);
  }

  private forget(job: Job): void {
    if (this.pending.get(job.url) === job) this.pending.delete(job.url);
  }

  private pump(): void {
    if (this.disposed || this.allSlotsStalled()) {
      for (const job of this.queue.splice(0)) {
        this.settle(job, null);
        this.forget(job);
      }
      return;
    }
    while (this.queue.length && this.active.size < this.options.concurrency) {
      const job = this.queue.shift();
      if (!job) break;
      this.active.add(job);
      job.timer = setTimeout(() => {
        this.settle(job, null);
        this.pump();
      }, this.options.timeoutMs);
      void this.run(job);
    }
  }

  private remember(url: string, title: string): void {
    this.cache.delete(url);
    this.cache.set(url, { title, expires: this.now() + this.options.cacheTtlMs });
    while (this.cache.size > this.options.cacheEntries) {
      const oldest = this.cache.keys().next();
      if (oldest.done) break;
      this.cache.delete(oldest.value);
    }
  }

  private async run(job: Job): Promise<void> {
    try {
      const response = await this.request(job.url);
      if (job.settled || this.disposed || response.status < 200 || response.status >= 300) return;
      const contentType = Object.entries(response.headers)
        .find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? '';
      if (!/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(contentType.trim()) ||
          response.arrayBuffer.byteLength > this.options.maxResponseBytes) return;
      const title = normalizeWebTitle(this.extract(response.text) ?? '');
      if (!title) return;
      this.remember(job.url, title);
      this.settle(job, title);
    } catch {
      // No automatic retries or raw URL/response logging. Caller decides
      // whether an explicit action warrants a user-facing notice.
    } finally {
      this.settle(job, null);
      this.active.delete(job);
      this.forget(job);
      this.pump();
    }
  }

  /** Unload invalidates all results, including late request completions. */
  dispose(): void {
    this.disposed = true;
    this.cache.clear();
    for (const job of this.active) this.settle(job, null);
    this.pump();
    this.pending.clear();
  }
}
