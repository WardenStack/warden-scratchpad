import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';
import { resolveTargetPath } from './renameScratchItem';

/**
 * Copies the absolute filesystem path of a scratch file or folder to the system clipboard.
 */
export async function copyScratchPath(
  storage: ScratchStorage,
  treeView?: vscode.TreeView<ScratchTreeItem>,
  targetItem?: ScratchTreeItem
): Promise<string | undefined> {
  const target = resolveTargetPath(storage, targetItem, treeView);
  if (!target) {
    vscode.window.showWarningMessage(
      'Select a scratch file or folder in the Scratch Files Explorer to copy its path.'
    );
    return undefined;
  }

  try {
    await vscode.env.clipboard.writeText(target.fullPath);
    vscode.window.showInformationMessage(`Copied path: ${target.fullPath}`);
    return target.fullPath;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to copy path. ${getErrorMessage(err)}`
    );
    return undefined;
  }
}
