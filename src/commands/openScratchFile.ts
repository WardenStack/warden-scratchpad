import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';

/**
 * Opens a scratch file as a real filesystem-backed document in the normal VS Code editor.
 * Preserves full compatibility with syntax highlighting, LSP, IntelliSense, formatters, and linters.
 */
export async function openScratchFile(
  storage: ScratchStorage,
  treeProvider: ScratchTreeProvider,
  target: ScratchTreeItem | string | undefined
): Promise<vscode.TextEditor | undefined> {
  const filePath = typeof target === 'string' ? target : target?.fullPath;
  if (!filePath) {
    return undefined;
  }

  try {
    const safePath = await storage.validateFileForOpen(filePath);
    const uri = vscode.Uri.file(safePath);
    const document = await vscode.workspace.openTextDocument(uri);
    return await vscode.window.showTextDocument(document, { preview: false });
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to open file. ${getErrorMessage(err)}`
    );
    treeProvider.refresh();
    return undefined;
  }
}
