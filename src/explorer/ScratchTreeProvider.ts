import * as path from 'path';
import * as vscode from 'vscode';
import { ScratchEntryType, ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';
import { isSamePath } from '../utils/paths';
import { ScratchTreeItem } from './ScratchTreeItem';

const WATCHER_DEBOUNCE_MS = 150;

/**
 * Native VS Code TreeDataProvider for the Scratch Files sidebar Explorer.
 */
export class ScratchTreeProvider
  implements vscode.TreeDataProvider<ScratchTreeItem>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    ScratchTreeItem | undefined | null | void
  >();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private watcher: vscode.FileSystemWatcher | undefined;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly storage: ScratchStorage) {}

  /**
   * Starts or restarts the filesystem watcher on the active scratch storage directory.
   */
  public resetWatcher(): void {
    this.disposeWatcher();

    if (typeof vscode.workspace.createFileSystemWatcher !== 'function') {
      return;
    }

    try {
      const pattern = new vscode.RelativePattern(
        vscode.Uri.file(this.storage.getRootPath()),
        '**/*'
      );
      this.watcher = vscode.workspace.createFileSystemWatcher(pattern);
      this.watcher.onDidCreate(() => this.scheduleRefresh());
      this.watcher.onDidDelete(() => this.scheduleRefresh());
      this.watcher.onDidChange(() => this.scheduleRefresh());
    } catch {
      // Watcher is an enhancement; explicit commands still refresh immediately.
      this.watcher = undefined;
    }
  }

  /**
   * Refreshes the entire tree or a specific subtree item.
   */
  public refresh(item?: ScratchTreeItem): void {
    this._onDidChangeTreeData.fire(item);
  }

  public getTreeItem(element: ScratchTreeItem): vscode.TreeItem {
    return element;
  }

  public async getChildren(element?: ScratchTreeItem): Promise<ScratchTreeItem[]> {
    if (element && !element.isDirectory) {
      return [];
    }

    try {
      const entries = await this.storage.listDirectory(element?.fullPath);
      return entries.map((entry) => new ScratchTreeItem(entry));
    } catch (err) {
      vscode.window.showErrorMessage(
        `Scratch Files: Unable to read scratch directory. ${getErrorMessage(err)}`
      );
      return [];
    }
  }

  public getParent(element: ScratchTreeItem): ScratchTreeItem | undefined {
    const rootPath = this.storage.getRootPath();
    const parentDir = path.dirname(element.fullPath);

    if (
      isSamePath(parentDir, rootPath) ||
      !this.storage.isInsideRoot(parentDir, false)
    ) {
      return undefined;
    }

    return this.createItemForPath(parentDir, 'directory');
  }

  /**
   * Constructs a ScratchTreeItem for a given path inside the scratch root (useful for TreeView.reveal).
   */
  public createItemForPath(
    fullPath: string,
    type: ScratchEntryType,
    isSymlink = false
  ): ScratchTreeItem {
    const resolved = path.resolve(fullPath);
    const relativePath = path.relative(this.storage.getRootPath(), resolved);
    return new ScratchTreeItem({
      name: path.basename(resolved),
      fullPath: resolved,
      relativePath,
      type,
      isSymlink,
    });
  }

  private scheduleRefresh(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      this.refresh();
    }, WATCHER_DEBOUNCE_MS);
  }

  private disposeWatcher(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    if (this.watcher) {
      this.watcher.dispose();
      this.watcher = undefined;
    }
  }

  public dispose(): void {
    this.disposeWatcher();
    this._onDidChangeTreeData.dispose();
  }
}
