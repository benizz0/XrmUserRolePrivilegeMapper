import type { EntityInfo } from '../core/model';
import type {
  ComponentRef,
  DataverseGateway,
  FileExchange,
  HostContext,
  LookupTarget,
  Progress,
  RequiredComponent,
  Row,
  SurveyStore,
  SurveySummary,
} from './types';

/** `window.chrome.webview`, injecté par WebView2. */
export interface WebViewChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

type HostMessage =
  | { id: number; kind: 'result'; value: unknown }
  | { id: number; kind: 'error'; message: string }
  | { id: number; kind: 'rows'; rows: Row[] }
  | { id: number; kind: 'progress'; done: number; total: number }
  | { kind: 'event'; name: string };

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  rows: Row[];
  progress?: Progress;
}

/** Appels numérotés vers l'hôte C#. Les gros résultats arrivent page par page (`rows`). */
export class WebViewBridge {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Map<string, Set<() => void>>();

  constructor(private readonly channel: WebViewChannel) {
    channel.addEventListener('message', (event) => this.receive(event.data as HostMessage));
  }

  call<T>(method: string, args: Record<string, unknown> = {}, progress?: Progress): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, rows: [], progress });
      this.channel.postMessage({ id, method, args });
    });
  }

  on(name: string, listener: () => void): () => void {
    const set = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, set.add(listener));
    return () => set.delete(listener);
  }

  private receive(message: HostMessage): void {
    if (message.kind === 'event') {
      this.listeners.get(message.name)?.forEach((listener) => listener());
      return;
    }
    const call = this.pending.get(message.id);
    if (!call) return;
    switch (message.kind) {
      case 'rows':
        for (const row of message.rows) call.rows.push(row);
        return;
      case 'progress':
        call.progress?.(message.done, message.total);
        return;
      case 'error':
        this.pending.delete(message.id);
        call.reject(new Error(message.message));
        return;
      case 'result':
        this.pending.delete(message.id);
        call.resolve(message.value ?? call.rows);
    }
  }
}

export class WebViewGateway implements DataverseGateway {
  constructor(private readonly bridge: WebViewBridge) {}

  getContext = () => this.bridge.call<HostContext>('getContext');
  connect = () => this.bridge.call<void>('connect');
  onConnectionChanged = (listener: () => void) => this.bridge.on('connectionChanged', listener);
  fetchAll = (fetchXml: string) => this.bridge.call<Row[]>('fetchAll', { fetchXml });
  getEntities = () => this.bridge.call<EntityInfo[]>('getEntities');
  getLookups = (entities: string[]) => this.bridge.call<LookupTarget[]>('getLookups', { entities });
  getRequiredComponents = (components: ComponentRef[], progress?: Progress) =>
    this.bridge.call<RequiredComponent[]>('getRequiredComponents', { components }, progress);
}

export class WebViewSurveyStore implements SurveyStore {
  readonly location = 'Dossier Settings de XrmToolBox';
  constructor(private readonly bridge: WebViewBridge) {}

  list = () => this.bridge.call<SurveySummary[]>('surveys.list');
  load = (id: string) => this.bridge.call<string>('surveys.load', { id });
  save = (id: string, json: string) => this.bridge.call<void>('surveys.save', { id, json });
  remove = (id: string) => this.bridge.call<void>('surveys.remove', { id });
}

/** Un message WebView2 est du JSON : le binaire y passe en base64. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]!);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export class WebViewFiles implements FileExchange {
  constructor(private readonly bridge: WebViewBridge) {}

  exportFile = async (fileName: string, content: string | Blob) =>
    this.bridge.call<boolean>('files.export', {
      fileName,
      ...(typeof content === 'string' ? { text: content } : { base64: await toBase64(content) }),
    });
  importJson = async () => (await this.bridge.call<{ json: string | null }>('files.import')).json;
}
