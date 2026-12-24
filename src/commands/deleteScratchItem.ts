import * as path from 'path';
import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { StorageConfiguration } from '../storage/StorageConfiguration';
import { getErrorMessage } from '../utils/errors';
import { resolveTargetPath } from './renameScratchItem';

/**
 * Deletes a scratch file or folder safely with clear confirmation prompts.
 * Non-empty folders ALWAYS require explicit modal confirmation detailing their contents.
 */
export async function deleteScratchItem(
  storage: ScratchStorage,
  storageConfig: StorageConfiguration,
  treeProvider: ScratchTreeProvider,
  treeView?: vscode.TreeView<ScratchTreeItem>,
  targetItem?: ScratchTreeItem
): Promise<boolean> {
  const target = resolveTargetPath(storage, targetItem, treeView);
  if (!target) {
    vscode.window.showWarningMessage(
      'Select a scratch file or folder in the Scratch Files Explorer to delete.'
    );
    return false;
  }

  const targetPath = target.fullPath;
  const itemName = path.basename(targetPath);

  let inspection;
  try {
    inspection = await storage.inspectForDelete(targetPath);
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Cannot delete "${itemName}". ${getErrorMessage(err)}`
    );
    return false;
  }

  if (!inspection.exists) {
    treeProvider.refresh();
    vscode.window.showWarningMessage(`"${itemName}" no longer exists on disk.`);
    return false;
  }

  const requireConfirmation =
    inspection.isNonEmptyDirectory || storageConfig.shouldConfirmDelete();

  if (requireConfirmation) {
    let message: string;
    let detail: string;

    if (inspection.isNonEmptyDirectory) {
      const countLabel =
        inspection.childCount === 1 ? '1 item' : `${inspection.childCount} items`;
      message = `Delete folder "${itemName}" and all of its contents?`;
      detail = `This folder contains ${countLabel} (and any nested files/subfolders). Everything inside "${itemName}" will be permanently deleted from disk.`;
    } else if (inspection.isSymlink) {
      message = `Delete symbolic link "${itemName}"?`;
      detail = 'Only the symbolic link will be removed. The linked target will not be modified.';
    } else if (inspection.type === 'directory') {
      message = `Delete empty folder "${itemName}"?`;
      detail = 'This folder will be permanently deleted from disk.';
    } else {
      message = `Delete scratch file "${itemName}"?`;
      detail = 'This file will be permanently deleted from disk.';
    }

    const choice = await vscode.window.showWarningMessage(
      message,
      { modal: true, detail },
      'Delete'
    );

    if (choice !== 'Delete') {
      return false;
    }
  }

  try {
    await storage.deleteItem(targetPath, {
      recursive: inspection.type === 'directory',
    });
    treeProvider.refresh();
    vscode.window.showInformationMessage(`Deleted "${itemName}".`);
    return true;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to delete "${itemName}". ${getErrorMessage(err)}`
    );
    return false;
  }
}
