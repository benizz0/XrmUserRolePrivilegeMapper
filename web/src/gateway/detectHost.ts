import { LabelError, labels } from '../labels';
import { BrowserFiles, BrowserLanguage, BrowserSurveyStore, warnBeforeUnload } from '../storage/browserStorage';
import type { Host } from './types';
import { WebApiGateway, type XrmGlobalContext } from './webApiGateway';
import {
  setUnsaved,
  WebViewBridge,
  WebViewFiles,
  WebViewGateway,
  webViewLanguage,
  WebViewSurveyStore,
  type WebViewChannel,
} from './webViewGateway';

/** Hôte virtuel servi par le plugin (voir WebViewHost.cs). */
const XRMTOOLBOX_HOST = 'urpm.xrmtoolbox.local';

type XrmWindow = Window & {
  GetGlobalContext?: () => XrmGlobalContext;
  Xrm?: { Utility?: { getGlobalContext?: () => XrmGlobalContext } };
  chrome?: { webview?: WebViewChannel };
};

export async function detectHost(): Promise<Host> {
  const self = window as XrmWindow;
  // Le nom d'hôte est vérifié aussi : d'autres applications Microsoft affichent Dynamics dans une WebView2.
  if (location.hostname === XRMTOOLBOX_HOST && self.chrome?.webview) {
    const bridge = new WebViewBridge(self.chrome.webview);
    return {
      kind: 'xrmtoolbox',
      gateway: new WebViewGateway(bridge),
      surveys: new WebViewSurveyStore(bridge),
      files: new WebViewFiles(bridge),
      language: await webViewLanguage(bridge),
      setUnsaved: (unsaved) => setUnsaved(bridge, unsaved),
    };
  }
  const xrm = await findXrmContext(self);
  if (xrm) {
    return {
      kind: 'solution',
      gateway: new WebApiGateway(xrm),
      surveys: new BrowserSurveyStore(xrm.getClientUrl()),
      files: new BrowserFiles(),
      language: new BrowserLanguage(xrm.userSettings?.languageId ?? xrm.getUserLcid?.()),
      setUnsaved: warnBeforeUnload,
    };
  }
  if (import.meta.env.DEV) return (await import('./demoHost')).createDemoHost();
  throw new LabelError(() => labels.errors.noContext);
}

async function findXrmContext(self: XrmWindow): Promise<XrmGlobalContext | null> {
  const script = globalContextScriptUrl(location.pathname);
  if (script && !self.GetGlobalContext) await loadScript(script);
  if (self.GetGlobalContext) return self.GetGlobalContext();
  for (const candidate of [self.parent, self.opener] as (XrmWindow | null)[]) {
    try {
      const context = candidate?.Xrm?.Utility?.getGlobalContext?.();
      if (context) return context;
    } catch {
      // Fenêtre d'une autre origine : pas la nôtre.
    }
  }
  return null;
}

/**
 * ClientGlobalContext.js.aspx est à la racine du dossier WebResources. Le préfixe de l'URL est conservé :
 * il porte l'organisation (on-premises) et le jeton de version.
 */
export function globalContextScriptUrl(pathname: string): string | null {
  const match = /^(.*\/webresources\/)/i.exec(pathname);
  return match ? `${match[1]}ClientGlobalContext.js.aspx` : null;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.append(script);
  });
}
