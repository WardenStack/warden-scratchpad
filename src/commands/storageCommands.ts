import * as vscode from 'vscode';
import { ScratchTreeProvider } from '../explorer/ScratchTreeProvider';
import { ScratchStorage } from '../storage/ScratchStorage';
import { StorageConfiguration } from '../storage/StorageConfiguration';
import { getErrorMessage } from '../utils/errors';
import { formatDisplayPath, isSamePath } from '../utils/paths';

/**
 * Ensures the active scratch storage folder exists and reveals it in the system file manager.
 */
export async function openStorageFolder(storage: ScratchStorage): Promise<boolean> {
  try {
    await storage.ensureInitialized();
    const rootUri = vscode.Uri.file(storage.getRootPath());
    await vscode.commands.executeCommand('revealFileInOS', rootUri);
    return true;
  } catch (err) {
    vscode.window.showErrorMessage(
      `Scratch Files: Unable to open storage folder. ${getErrorMessage(err)}`
    );
    return false;
  }
}

/**
 * Opens a native folder picker so the user can change scratchFiles.storageLocation.
 * Existing files in the previous directory are never moved, copied, or deleted.
 */
export async function changeStorageLocation(
  storage: ScratchStorage,
  storageConfig: StorageConfiguration,
  treeProvider: ScratchTreeProvider,
  onStorageRootUpdated?: (newRootPath: string) => void
): Promise<string | undefined> {
  const previousRoot = storage.getRootPath();

  const selected = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    defaultUri: vscode.Uri.file(previousRoot),
    openLabel: 'Select Scratch Storage Folder',
    title: 'Choose Scratch Files Storage Location',
  });

  if (!selected || selected.length === 0) {
    return undefined;
  }

  const chosenPath = selected[0].fsPath;
  if (isSamePath(previousRoot, chosenPath)) {
    vscode.window.showInformationMessage(
      `Scratch Files is already using "${formatDisplayPath(previousRoot)}".`
    );
    return previousRoot;
  }

  const updated = await storageConfig.updateStorageLocation(chosenPath);
  if (!updated) {
    return undefined;
  }

  const newRoot = storage.getRootPath();
  treeProvider.resetWatcher();
  treeProvider.refresh();
  onStorageRootUpdated?.(newRoot);

  vscode.window.showInformationMessage(
    `Scratch Files storage switched to "${formatDisplayPath(newRoot)}". Existing files in "${formatDisplayPath(previousRoot)}" were preserved.`
  );
  return newRoot;
}
