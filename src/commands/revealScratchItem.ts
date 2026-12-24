import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';
import { resolveTargetPath } from './renameScratchItem';

/**
 * Reveals a scratch file or folder in the operating system's native file manager.
 */
export async function revealScratchItem(
  storage: ScratchStorage,
  treeView?: vscode.TreeView<ScratchTreeItem>,
  targetItem?: ScratchTreeItem
): Promise<boolean> {
  const target = resolveTargetPath(storage, targetItem, treeView);
  const fullPath = target?.fullPath ?? storage.getRootPath();

  try {
    if (!target) {
      await storage.ensureInitialized();
    } else if (!(await storage.exists(fullPath))) {
      vscode.window.showWarningMessage('The selected scratch item no longer exists on disk.');
      return false;
    }

    await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(fullPath));
    return true;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Unable to reveal item in file manager. ${getErrorMessage(err)}`
    );
    return false;
  }
}
