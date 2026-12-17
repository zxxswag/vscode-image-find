import * as vscode from 'vscode';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { OcrService } from './ocr';
import { tiles } from './indexer';

const viewType = 'imageFind.preview';

class ImageEditor implements vscode.CustomReadonlyEditorProvider {
  private readonly panels = new Set<vscode.WebviewPanel>();
  private readonly pending = new Set<vscode.WebviewPanel>();
  private readonly ready = new Set<vscode.WebviewPanel>();

  constructor(private readonly assets: vscode.Uri, private readonly ocr: OcrService) {}

  find() {
    const panel = [...this.panels].find(p => p.active);
    if (!panel) return;
    if (!this.ready.has(panel)) this.pending.add(panel);
    else void panel.webview.postMessage({ type: 'find' });
  }

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose() {} };
  }

  async resolveCustomEditor({ uri }: vscode.CustomDocument, panel: vscode.WebviewPanel) {
    this.panels.add(panel);
    const web = panel.webview;
    web.options = { enableScripts: true, localResourceRoots: [this.assets] };
    const subscriptions: vscode.Disposable[] = [];
    let revision = 0;
    let job = 0;
    let timer: NodeJS.Timeout | undefined;
    const settings = () => web.postMessage({
      type: 'config',
      separators: vscode.workspace.getConfiguration('editor', uri).get<string>('wordSeparators', ''),
    });

    async function reload() {
      const version = ++revision;
      job++;
      try {
        const data = await vscode.workspace.fs.readFile(uri);
        if (version !== revision) return;
        const bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
        await web.postMessage({ type: 'image', version, bytes });
      } catch {
        if (version === revision) void web.postMessage({ type: 'loadError', version });
      }
    }

    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), '*'));
    const changed = (target: vscode.Uri) => {
      if (target.toString() !== uri.toString() || !this.ready.has(panel)) return;
      clearTimeout(timer);
      timer = setTimeout(reload, 150);
    };
    subscriptions.push(watcher, watcher.onDidCreate(changed), watcher.onDidChange(changed),
      watcher.onDidDelete(changed), vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('editor.wordSeparators', uri)) void settings();
      }),
      web.onDidReceiveMessage(async msg => {
        if (msg.type === 'ready') {
          this.ready.add(panel);
          void settings();
          if (this.pending.delete(panel)) void web.postMessage({ type: 'find' });
          await reload();
        } else if (msg.type === 'reload') {
          await reload();
        } else if (msg.type === 'tile' && msg.version === revision) {
          const { width, height, index, bytes, scale } = msg;
          if (![width, height].every(v => Number.isInteger(v) && v > 0 && v <= 1_000_000)
            || !Number.isInteger(index) || !(bytes instanceof ArrayBuffer) || bytes.byteLength > 40_000_000) {
            void web.postMessage({ type: 'ocrError', version: revision });
            return;
          }
          const tile = tiles(width, height, scale === 2 ? 2 : 1)[index];
          if (!tile) return;
          const token = ++job;
          const alive = () => job === token;
          const send = (type: string, data = {}) => {
            if (alive()) void web.postMessage({ type, version: revision, ...data });
          };
          try {
            const words = await this.ocr.recognize(Buffer.from(bytes), tile,
              progress => send('progress', { progress }), alive);
            send('words', { words, index });
          } catch (error) {
            console.error('Image Find OCR', error);
            send('ocrError');
          }
        }
      }));
    panel.onDidDispose(() => {
      job++;
      revision++;
      clearTimeout(timer);
      this.ready.delete(panel);
      this.pending.delete(panel);
      this.panels.delete(panel);
      for (const item of subscriptions) item.dispose();
    });
    const asset = (file: string) => web.asWebviewUri(vscode.Uri.joinPath(this.assets, file)).toString();
    const template = await readFile(join(this.assets.fsPath, 'view.html'), 'utf8');
    if (this.panels.has(panel)) web.html = template
      .replaceAll('{{nonce}}', randomBytes(16).toString('hex'))
      .replace('{{source}}', web.cspSource)
      .replace('{{css}}', asset('view.css'))
      .replace('{{script}}', asset('view.js'));
  }
}

export function activate(context: vscode.ExtensionContext) {
  const assets = vscode.Uri.joinPath(context.extensionUri, 'dist');
  const ocr = new OcrService(assets.fsPath);
  const editor = new ImageEditor(assets, ocr);
  context.subscriptions.push(ocr, vscode.window.registerCustomEditorProvider(viewType, editor, {
    webviewOptions: { retainContextWhenHidden: true },
    supportsMultipleEditorsPerDocument: false,
  }), vscode.commands.registerCommand('imageFind.find', () => editor.find()));
}
