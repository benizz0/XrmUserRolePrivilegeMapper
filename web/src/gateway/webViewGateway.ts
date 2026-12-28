import type { EntityInfo } from '../core/model';
import type { Relationship } from '../core/parentalRelations';
import { LabelError, labels } from '../labels';
import type {
  ComponentRef,
  DataverseGateway,
  FileExchange,
  HostContext,
  LanguageStore,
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

/** Erreurs que l'hôte désigne sans les rédiger : les textes sont ici. Voir AccessMapperControl.cs. */
type ErrorCode = 'notConnected';

type HostMessage =
  | { id: number; kind: 'result'; value: unknown }
  | { id: number; kind: 'error'; message: string; code?: ErrorCode | null }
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
        call.reject(message.code ? new LabelError(() => labels.errors[message.code!]) : new Error(message.message));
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
  onConnectionChanged = (listener: () => void) => this.bridge.on('connectionChanged', listener);
  fetchAll = (fetchXml: string) => this.bridge.call<Row[]>('fetchAll', { fetchXml });
  getEntities = () => this.bridge.call<EntityInfo[]>('getEntities');
  getLanguages = () => this.bridge.call<number[]>('getLanguages');
  getLookups = (entities: string[]) => this.bridge.call<LookupTarget[]>('getLookups', { entities });
  getRelationships = (entities: string[]) => this.bridge.call<Relationship[]>('getRelationships', { entities });
  getRequiredComponents = (components: ComponentRef[], progress?: Progress) =>
    this.bridge.call<RequiredComponent[]>('getRequiredComponents', { components }, progress);
}

export class WebViewSurveyStore implements SurveyStore {
  constructor(private readonly bridge: WebViewBridge) {}

  get location() {
    return labels.surveys.inXrmToolBox;
  }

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
      fileType: labels.dialogs.file(/\.[^.]*$/.exec(fileName)?.[0] ?? ''),
      ...(typeof content === 'string' ? { text: content } : { base64: await toBase64(content) }),
    });
  importJson = async () => (await this.bridge.call<{ json: string | null }>('files.import', { fileType: labels.dialogs.surveyFile })).json;
}

/** Le choix est gardé par l'hôte : le stockage de la page est dans un dossier temporaire. */
export async function webViewLanguage(bridge: WebViewBridge): Promise<LanguageStore> {
  return {
    initial: await bridge.call<number>('language.get').catch(() => null),
    save: (lcid) => bridge.call<void>('language.save', { lcid }),
  };
}

/** L'hôte pose cette question avant de fermer ; null : rien à perdre. */
export const setUnsaved = (bridge: WebViewBridge, unsaved: boolean): void =>
  void bridge.call('setUnsaved', { question: unsaved ? labels.dialogs.closeUnsaved : null });
