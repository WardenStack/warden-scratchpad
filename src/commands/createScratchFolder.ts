import * as path from 'path';
import * as vscode from 'vscode';
import { ScratchTreeItem } from '../explorer/ScratchTreeItem';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { getErrorMessage } from '../utils/errors';
import { isSamePath, resolveSafeChildPath } from '../utils/paths';
import { validateRelativePath } from '../utils/validation';
import { resolveTargetParentDir } from './createScratchFile';

/**
 * Prompts for a folder name (supporting nested folder paths), creates it on disk inside the
 * scratch storage root, and refreshes the Scratch Explorer.
 */
export async function createScratchFolder(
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
    title: 'New Scratch Folder',
    prompt: `Enter a folder name ${locationHint} (nested paths like "experiments/sql" are supported)`,
    placeHolder: 'e.g., experiments or api/v2',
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
    const createdPath = await storage.createFolder(input, parentDir);
    treeProvider.refresh();

    if (treeView?.visible) {
      const item = treeProvider.createItemForPath(createdPath, 'directory');
      await Promise.resolve(treeView.reveal(item, { select: true, focus: false })).catch(
        () => undefined
      );
    }

    const relativeCreated = path.relative(rootPath, createdPath);
    vscode.window.showInformationMessage(`Created scratch folder "${relativeCreated}".`);
    return createdPath;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Failed to create folder. ${getErrorMessage(err)}`
    );
    return undefined;
  }
}
