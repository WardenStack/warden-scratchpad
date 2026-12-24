import * as vscode from 'vscode';
import { copyScratchPath } from './commands/copyScratchPath';
import { createScratchFile, createUntitledScratchFile } from './commands/createScratchFile';
import { createScratchFolder } from './commands/createScratchFolder';
import { deleteScratchItem } from './commands/deleteScratchItem';
import { openScratchFile } from './commands/openScratchFile';
import { renameScratchItem } from './commands/renameScratchItem';
import { revealScratchItem } from './commands/revealScratchItem';
import { changeStorageLocation, openStorageFolder } from './commands/storageCommands';
import { ScratchTreeItem } from './explorer/ScratchTreeItem';
import { ScratchTreeProvider } from './explorer/ScratchTreeProvider';
import { ScratchStorage } from './storage/ScratchStorage';
import { StorageConfiguration } from './storage/StorageConfiguration';
import { formatDisplayPath } from './utils/paths';

export const VIEW_ID = 'scratchFilesExplorer';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const storage = new ScratchStorage();
  const storageConfig = new StorageConfiguration(storage);

  try {
    await storageConfig.initialize();
  } catch {
    // Error notification already shown by StorageConfiguration.initialize()
  }

  const treeProvider = new ScratchTreeProvider(storage);
  treeProvider.resetWatcher();

  const treeView = vscode.window.createTreeView<ScratchTreeItem>(VIEW_ID, {
    treeDataProvider: treeProvider,
    showCollapseAll: true,
    canSelectMany: false,
  });

  const updateViewDescription = (rootPath: string): void => {
    treeView.description = formatDisplayPath(rootPath);
  };

  updateViewDescription(storage.getRootPath());

  const storageRootSubscription = storageConfig.onDidChangeStorageRoot(({ currentRoot }) => {
    updateViewDescription(currentRoot);
    treeProvider.resetWatcher();
    treeProvider.refresh();
  });

  context.subscriptions.push(
    storageConfig,
    storageRootSubscription,
    treeProvider,
    treeView,
    vscode.commands.registerCommand('scratchFiles.createFile', (item?: ScratchTreeItem) =>
      createScratchFile(storage, treeProvider, treeView, item)
    ),
    vscode.commands.registerCommand('scratchFiles.createUntitledFile', (item?: ScratchTreeItem) =>
      createUntitledScratchFile(storage, treeProvider, treeView, item)
    ),
    vscode.commands.registerCommand('scratchFiles.createFolder', (item?: ScratchTreeItem) =>
      createScratchFolder(storage, treeProvider, treeView, item)
    ),
    vscode.commands.registerCommand(
      'scratchFiles.openFile',
      (item?: ScratchTreeItem | string) => openScratchFile(storage, treeProvider, item)
    ),
    vscode.commands.registerCommand('scratchFiles.rename', (item?: ScratchTreeItem) =>
      renameScratchItem(storage, treeProvider, treeView, item)
    ),
    vscode.commands.registerCommand('scratchFiles.delete', (item?: ScratchTreeItem) =>
      deleteScratchItem(storage, storageConfig, treeProvider, treeView, item)
    ),
    vscode.commands.registerCommand('scratchFiles.revealInOS', (item?: ScratchTreeItem) =>
      revealScratchItem(storage, treeView, item)
    ),
    vscode.commands.registerCommand('scratchFiles.copyPath', (item?: ScratchTreeItem) =>
      copyScratchPath(storage, treeView, item)
    ),
    vscode.commands.registerCommand('scratchFiles.refresh', () => {
      treeProvider.refresh();
    }),
    vscode.commands.registerCommand('scratchFiles.openStorage', () =>
      openStorageFolder(storage)
    ),
    vscode.commands.registerCommand('scratchFiles.changeStorageLocation', () =>
      changeStorageLocation(storage, storageConfig, treeProvider, updateViewDescription)
    ),
    vscode.commands.registerCommand('scratchFiles.focusExplorer', async () => {
      await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    })
  );
}

export function deactivate(): void {
  // All resources are cleaned up via context.subscriptions
}
