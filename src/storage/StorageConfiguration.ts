import * as vscode from 'vscode';
import { getErrorMessage } from '../utils/errors';
import { DEFAULT_STORAGE_SETTING, formatDisplayPath, isSamePath } from '../utils/paths';
import { validateStorageDirectoryPath } from '../utils/validation';
import { ScratchStorage } from './ScratchStorage';

export const CONFIG_SECTION = 'scratchFiles';
export const STORAGE_LOCATION_KEY = 'storageLocation';
export const CONFIRM_DELETE_KEY = 'confirmDelete';

export interface StorageRootChangeEvent {
  previousRoot: string;
  currentRoot: string;
}

/**
 * Manages application-scoped VS Code settings for Scratch Files and synchronizes
 * configuration updates with ScratchStorage without ever moving or deleting old files.
 */
export class StorageConfiguration implements vscode.Disposable {
  private readonly _onDidChangeStorageRoot = new vscode.EventEmitter<StorageRootChangeEvent>();
  public readonly onDidChangeStorageRoot = this._onDidChangeStorageRoot.event;

  private readonly disposables: vscode.Disposable[] = [];
  private isApplyingProgrammaticUpdate = false;

  constructor(private readonly storage: ScratchStorage) {
    this.disposables.push(
      this._onDidChangeStorageRoot,
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(`${CONFIG_SECTION}.${STORAGE_LOCATION_KEY}`)) {
          void this.handleConfigurationChange();
        }
      })
    );
  }

  /**
   * Returns the raw configured storageLocation string from VS Code settings.
   */
  public getConfiguredStorageLocation(): string {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const configured = config.get<string>(STORAGE_LOCATION_KEY);
    if (!configured || configured.trim().length === 0) {
      return DEFAULT_STORAGE_SETTING;
    }
    return configured.trim();
  }

  /**
   * Returns whether deletion of files and empty folders should prompt for confirmation.
   * Non-empty folders always require confirmation regardless of this setting.
   */
  public shouldConfirmDelete(): boolean {
    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    return config.get<boolean>(CONFIRM_DELETE_KEY, true);
  }

  /**
   * Initializes storage from the current VS Code configuration.
   * Falls back gracefully to ~/.vscode-scratch if the configured path is invalid or inaccessible.
   */
  public async initialize(): Promise<void> {
    const configured = this.getConfiguredStorageLocation();
    const validation = validateStorageDirectoryPath(configured);

    if (!validation.valid) {
      vscode.window.showErrorMessage(
        `Scratch Files: Invalid storage location "${configured}". ${validation.error ?? ''} Falling back to ${DEFAULT_STORAGE_SETTING}.`
      );
      await this.storage.setRootPath(DEFAULT_STORAGE_SETTING);
      return;
    }

    try {
      await this.storage.setRootPath(configured);
    } catch (err) {
      const message = getErrorMessage(err);
      if (configured !== DEFAULT_STORAGE_SETTING) {
        vscode.window.showErrorMessage(
          `Scratch Files: Unable to initialize "${configured}" (${message}). Falling back to ${DEFAULT_STORAGE_SETTING}.`
        );
        await this.storage.setRootPath(DEFAULT_STORAGE_SETTING);
      } else {
        vscode.window.showErrorMessage(
          `Scratch Files: Unable to initialize storage directory (${message}).`
        );
        throw err;
      }
    }
  }

  /**
   * Validates, initializes, and persists a new application-scoped storage directory.
   * Does not move, copy, or delete files in the previous directory.
   */
  public async updateStorageLocation(newPath: string): Promise<boolean> {
    const previousRoot = this.storage.getRootPath();
    const validation = validateStorageDirectoryPath(newPath);

    if (!validation.valid || !validation.resolvedPath) {
      vscode.window.showErrorMessage(
        `Scratch Files: Invalid storage path. ${validation.error ?? ''}`
      );
      return false;
    }

    try {
      await this.storage.setRootPath(newPath);
    } catch (err) {
      vscode.window.showErrorMessage(
        `Scratch Files: Could not switch storage location. ${getErrorMessage(err)}`
      );
      return false;
    }

    const currentRoot = this.storage.getRootPath();
    const displayValue = formatDisplayPath(currentRoot);

    this.isApplyingProgrammaticUpdate = true;
    try {
      const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
      await config.update(STORAGE_LOCATION_KEY, displayValue, vscode.ConfigurationTarget.Global);
    } finally {
      this.isApplyingProgrammaticUpdate = false;
    }

    if (!isSamePath(previousRoot, currentRoot)) {
      this._onDidChangeStorageRoot.fire({ previousRoot, currentRoot });
    }

    return true;
  }

  private async handleConfigurationChange(): Promise<void> {
    if (this.isApplyingProgrammaticUpdate) {
      return;
    }

    const previousRoot = this.storage.getRootPath();
    const configured = this.getConfiguredStorageLocation();
    const validation = validateStorageDirectoryPath(configured);

    if (!validation.valid || !validation.resolvedPath) {
      vscode.window.showErrorMessage(
        `Scratch Files: Invalid storage location "${configured}". ${validation.error ?? ''} Keeping previous location (${formatDisplayPath(previousRoot)}).`
      );
      return;
    }

    if (isSamePath(previousRoot, validation.resolvedPath)) {
      return;
    }

    try {
      await this.storage.setRootPath(configured);
      const currentRoot = this.storage.getRootPath();
      this._onDidChangeStorageRoot.fire({ previousRoot, currentRoot });
      vscode.window.showInformationMessage(
        `Scratch Files storage switched to "${formatDisplayPath(currentRoot)}". Existing files in "${formatDisplayPath(previousRoot)}" were preserved.`
      );
    } catch (err) {
      vscode.window.showErrorMessage(
        `Scratch Files: Failed to switch storage to "${configured}". ${getErrorMessage(err)} Keeping "${formatDisplayPath(previousRoot)}".`
      );
    }
  }

  public dispose(): void {
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.disposables.length = 0;
  }
}
