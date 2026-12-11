import type * as vscode from 'vscode';
import * as path from 'node:path';
import { Repository } from './git';
import { blame, BlameLine } from './blame';
import { dialogLine } from './dialog';

/** Decorations stay attached to each side's actual document/revision. */
export class DiffBlame implements vscode.Disposable {
  private enabled = false;
  private disposed = false;
  private ticket = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private decoration: vscode.TextEditorDecorationType;
  private createDecoration() { return this.api.window.createTextEditorDecorationType({ before: {
    color: new this.api.ThemeColor('editorLineNumber.foreground'), margin: '0 2em 0 0', width: '29ch',
    fontStyle: 'normal',
  } }); }
  private listeners: vscode.Disposable[];

  constructor(private api: typeof vscode, private allowed: (root: string) => boolean) {
    this.decoration = this.createDecoration();
    this.listeners = [
      this.api.window.onDidChangeVisibleTextEditors(() => this.update()),
      this.api.window.onDidChangeActiveTextEditor(() => this.update()),
      this.api.window.tabGroups.onDidChangeTabs(() => this.update()),
      this.api.workspace.onDidChangeTextDocument(() => this.update()),
    ];
  }

  toggle(): void { this.enabled = !this.enabled; this.update(); }

  update(): void {
    ++this.ticket;
    clearTimeout(this.timer);
    for (const editor of this.api.window.visibleTextEditors) editor.setDecorations(this.decoration, []);
    void this.api.commands.executeCommand('setContext', 'projectGit.blameEnabled', this.enabled);
    if (this.enabled && !this.disposed) {
      const ticket = this.ticket;
      this.timer = setTimeout(() => void this.render(ticket), 200);
    }
  }

  private async render(ticket: number): Promise<void> {
    const input = this.api.window.tabGroups.activeTabGroup.activeTab?.input;
    if (!(input instanceof this.api.TabInputTextDiff) || input.original.scheme !== 'project-git-content') return;
    const editors = this.api.window.visibleTextEditors.filter(e => [input.original.toString(), input.modified.toString()].includes(e.document.uri.toString()));
    const base = JSON.parse(input.original.query) as { root: string; file: string; ref: string };
    if (!this.allowed(base.root)) return;
    const failures: string[] = [];
    await Promise.all(editors.map(async editor => {
      const doc = editor.document, version = doc.version;
      try {
        let lines: BlameLine[];
        if (doc.uri.scheme === 'project-git-content') {
          const data = JSON.parse(doc.uri.query) as { root: string; file: string; ref: string };
          if (data.ref === 'empty' || !this.allowed(data.root)) return;
          lines = await blame(new Repository(data.root), data.file, data.ref);
        } else if (doc.uri.scheme === 'file') {
          const file = path.relative(base.root, doc.uri.fsPath).split(path.sep).join('/');
          const repo = new Repository(base.root), head = await repo.head();
          const tracked = head && await repo.run(['--literal-pathspecs', 'ls-tree', '--name-only', head.hash, '--', file]);
          lines = head && tracked ? await blame(repo, file, head.hash, doc.getText()) : Array.from({ length: doc.lineCount }, (_, line) => ({ line, hash: '', author: '未提交', date: '', summary: '本地新增文件' }));
        } else return;
        if (this.disposed || ticket !== this.ticket || version !== doc.version) return;
        editor.setDecorations(this.decoration, lines.filter(line => line.line < doc.lineCount).map(line => {
          const hover = new this.api.MarkdownString();
          hover.appendText(`${line.author}\n${line.date}\n${line.hash}\n${line.summary}`);
          return {
            range: new this.api.Range(line.line, 0, line.line, 0), hoverMessage: hover,
            renderOptions: { before: { contentText: dialogLine(`${line.date}  ${line.author}`.trim(), 28) } },
          };
        }));
      } catch (error) { failures.push(error instanceof Error ? error.message : String(error)); }
    }));
    if (failures.length && ticket === this.ticket && !this.disposed) void this.api.window.showWarningMessage(`Project Git：无法读取逐行注释。${failures[0]}`);
  }

  dispose(): void {
    this.disposed = true; ++this.ticket; clearTimeout(this.timer);
    for (const item of this.listeners) item.dispose();
    this.decoration.dispose();
  }
}
