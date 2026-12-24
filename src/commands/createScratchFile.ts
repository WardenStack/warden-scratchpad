import * as path from 'path';
import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';
import { isSamePath, resolveSafeChildPath } from '../utils/paths';
import { validateRelativePath } from '../utils/validation';

/**
 * Resolves the target parent directory for file/folder creation based on context item or tree selection.
 */
export function resolveTargetParentDir(
  storage: ScratchStorage,
  targetItem?: ScratchTreeItem,
  treeView?: vscode.TreeView<ScratchTreeItem>
): string {
  const effectiveItem = targetItem ?? treeView?.selection[0];
  if (!effectiveItem) {
    return storage.getRootPath();
  }

  const candidateDir = effectiveItem.isDirectory
    ? effectiveItem.fullPath
    : path.dirname(effectiveItem.fullPath);

  return storage.isInsideRoot(candidateDir, true) ? candidateDir : storage.getRootPath();
}

/**
 * Prompts for a filename (supporting extensions and nested paths), creates a real file on disk,
 * refreshes the Scratch Explorer, and immediately opens it in the native VS Code editor.
 */
export async function createScratchFile(
  storage: ScratchStorage,
  treeProvider: ScratchTreeProvider,
  treeView?: vscode.TreeView<ScratchTreeItem>,
  targetItem?: ScratchTreeItem
): Promise<string | undefined> {
  const parentDir = resolveTargetParentDir(storage, targetItem, treeView);
  const rootPath = storage.getRootPath();
  const relativeParent = isSamePath(parentDir, rootPath)
    ? ''
    : path.relative(rootPath, parentDir);

  const locationHint = relativeParent ? `inside "${relativeParent}"` : 'in scratch root';

  const input = await vscode.window.showInputBox({
    title: 'New Scratch File',
    prompt: `Enter a filename ${locationHint} (nested paths like "api/query.sql" are supported)`,
    placeHolder: 'e.g., experiment.ts, query.sql, or notes/todo.md',
    validateInput: async (value: string) => {
      const check = validateRelativePath(value);
      if (!check.valid) {
        return check.error;
      }
      try {
        const candidatePath = resolveSafeChildPath(rootPath, value, parentDir);
        if (await storage.exists(candidatePath)) {
          return `A file or folder already exists at "${value.trim()}".`;
        }
      } catch (err) {
        return getErrorMessage(err);
      }
      return undefined;
    },
  });

  if (input === undefined) {
    return undefined;
  }

  try {
    const createdPath = await storage.createFile(input, parentDir);
    treeProvider.refresh();

    if (treeView?.visible) {
      const item = treeProvider.createItemForPath(createdPath, 'file');
      await Promise.resolve(treeView.reveal(item, { select: true, focus: false })).catch(
        () => undefined
      );
    }

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(createdPath));
    await vscode.window.showTextDocument(doc, { preview: false });

    const relativeCreated = path.relative(rootPath, createdPath);
    vscode.window.showInformationMessage(`Created scratch file "${relativeCreated}".`);
    return createdPath;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to create file. ${getErrorMessage(err)}`
    );
    return undefined;
  }
}

/**
 * Quickly creates a collision-free scratch file (e.g. scratch-1.txt) on disk inside the scratch
 * directory and opens it immediately in the native VS Code editor.
 */
export async function createUntitledScratchFile(
  storage: ScratchStorage,
  treeProvider: ScratchTreeProvider,
  treeView?: vscode.TreeView<ScratchTreeItem>,
  targetItem?: ScratchTreeItem
): Promise<string | undefined> {
  const parentDir = resolveTargetParentDir(storage, targetItem, treeView);

  try {
    const createdPath = await storage.createUniqueUntitledFile(parentDir, '.txt', 'scratch');
    treeProvider.refresh();

    if (treeView?.visible) {
      const item = treeProvider.createItemForPath(createdPath, 'file');
      await Promise.resolve(treeView.reveal(item, { select: true, focus: false })).catch(
        () => undefined
      );
    }

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(createdPath));
    await vscode.window.showTextDocument(doc, { preview: false });

    const relativeCreated = path.relative(storage.getRootPath(), createdPath);
    vscode.window.showInformationMessage(`Created scratch file "${relativeCreated}".`);
    return createdPath;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to create untitled scratch file. ${getErrorMessage(err)}`
    );
    return undefined;
  }
}
