import * as path from 'path';
import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';
import { isSamePath, resolveSafeChildPath } from '../utils/paths';
import { validateEntryName } from '../utils/validation';

/**
 * Resolves a target path for item-level commands (rename, delete, reveal, copy path).
 * Prefers explicit tree item, then current tree selection, then active editor if inside scratch root.
 */
export function resolveTargetPath(
  storage: ScratchStorage,
  targetItem?: ScratchTreeItem,
  treeView?: vscode.TreeView<ScratchTreeItem>
): { fullPath: string; isDirectory: boolean } | undefined {
  const item = targetItem ?? treeView?.selection[0];
  if (item) {
    return { fullPath: item.fullPath, isDirectory: item.isDirectory };
  }

  const activeDoc = vscode.window.activeTextEditor?.document;
  if (
    activeDoc &&
    activeDoc.uri.scheme === 'file' &&
    storage.isInsideRoot(activeDoc.uri.fsPath, false)
  ) {
    return { fullPath: activeDoc.uri.fsPath, isDirectory: false };
  }

  return undefined;
}

/**
 * Computes default input selection range highlighting only the basename stem before the extension.
 */
function getRenameSelectionRange(name: string, isDirectory: boolean): [number, number] {
  if (isDirectory) {
    return [0, name.length];
  }
  const dotIndex = name.lastIndexOf('.');
  if (dotIndex > 0) {
    return [0, dotIndex];
  }
  return [0, name.length];
}

/**
 * Renames a scratch file or folder with live collision validation and editor continuity.
 */
export async function renameScratchItem(
  storage: ScratchStorage,
  treeProvider: ScratchTreeProvider,
  treeView?: vscode.TreeView<ScratchTreeItem>,
  targetItem?: ScratchTreeItem
): Promise<string | undefined> {
  const target = resolveTargetPath(storage, targetItem, treeView);
  if (!target) {
    vscode.window.showWarningMessage(
      'Select a scratch file or folder in the Scratch Files Explorer to rename.'
    );
    return undefined;
  }

  const oldPath = target.fullPath;
  const oldName = path.basename(oldPath);
  const parentDir = path.dirname(oldPath);
  const rootPath = storage.getRootPath();

  const newName = await vscode.window.showInputBox({
    title: target.isDirectory ? 'Rename Scratch Folder' : 'Rename Scratch File',
    prompt: `Enter a new name for "${oldName}"`,
    value: oldName,
    valueSelection: getRenameSelectionRange(oldName, target.isDirectory),
    validateInput: async (value: string) => {
      const trimmed = value.trim();
      const check = validateEntryName(trimmed);
      if (!check.valid) {
        return check.error;
      }

      if (trimmed === oldName) {
        return undefined;
      }

      try {
        const destination = resolveSafeChildPath(rootPath, trimmed, parentDir);
        const isCaseOnly = isSamePath(oldPath, destination, 'win32');
        if (!isCaseOnly && (await storage.exists(destination))) {
          return `A file or folder named "${trimmed}" already exists.`;
        }
      } catch (err) {
        return getErrorMessage(err);
      }

      return undefined;
    },
  });

  if (newName === undefined) {
    return undefined;
  }

  const trimmedNewName = newName.trim();
  if (trimmedNewName === oldName) {
    return oldPath;
  }

  // Save dirty active document before renaming to prevent losing unsaved edits
  const activeEditor = vscode.window.activeTextEditor;
  const wasActiveFile =
    !target.isDirectory &&
    activeEditor?.document.uri.scheme === 'file' &&
    isSamePath(activeEditor.document.uri.fsPath, oldPath);

  if (wasActiveFile && activeEditor.document.isDirty) {
    await activeEditor.document.save();
  }

  try {
    const renamedPath = await storage.renameItem(oldPath, trimmedNewName);
    treeProvider.refresh();

    if (wasActiveFile) {
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(renamedPath));
      await vscode.window.showTextDocument(doc, { preview: false });
    }

    if (treeView?.visible) {
      const item = treeProvider.createItemForPath(
        renamedPath,
        target.isDirectory ? 'directory' : 'file'
      );
      await Promise.resolve(treeView.reveal(item, { select: true, focus: false })).catch(
        () => undefined
      );
    }

    vscode.window.showInformationMessage(`Renamed "${oldName}" to "${trimmedNewName}".`);
    return renamedPath;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to rename "${oldName}". ${getErrorMessage(err)}`
    );
    return undefined;
  }
}
