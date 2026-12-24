import * as vscode from 'vscode';
import { ScratchEntry } from '../storage/ScratchStorage';

export const CONTEXT_SCRATCH_FILE = 'scratchFile';
export const CONTEXT_SCRATCH_FOLDER = 'scratchFolder';

/**
 * Tree item representing a real filesystem-backed scratch file or folder.
 * Uses resourceUri + ThemeIcon.File / ThemeIcon.Folder so VS Code automatically
 * applies the user's active file icon theme and light/dark theme colors.
 */
export class ScratchTreeItem extends vscode.TreeItem {
  public readonly entry: ScratchEntry;
  public readonly fullPath: string;
  public readonly relativePath: string;
  public readonly isDirectory: boolean;
  public readonly isSymlink: boolean;

  constructor(entry: ScratchEntry) {
    const isDirectory = entry.type === 'directory';
    super(
      entry.name,
      isDirectory
        ? vscode.TreeItemCollapsibleState.Collapsed
        : vscode.TreeItemCollapsibleState.None
    );

    this.entry = entry;
    this.fullPath = entry.fullPath;
    this.relativePath = entry.relativePath;
    this.isDirectory = isDirectory;
    this.isSymlink = entry.isSymlink;

    this.id = entry.fullPath;
    this.resourceUri = vscode.Uri.file(entry.fullPath);
    this.iconPath = isDirectory ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
    this.contextValue = isDirectory ? CONTEXT_SCRATCH_FOLDER : CONTEXT_SCRATCH_FILE;
    this.tooltip = entry.isSymlink
      ? `${entry.fullPath} (symbolic link)`
      : entry.fullPath;
    this.description = entry.isSymlink ? 'symlink' : undefined;

    if (!isDirectory) {
      this.command = {
        command: 'scratchFiles.openFile',
        title: 'Open Scratch File',
        arguments: [this],
      };
    }
  }
}
