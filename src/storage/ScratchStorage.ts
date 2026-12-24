import * as fs from 'fs';
import * as path from 'path';
import { ScratchErrorCode, ScratchFileError, mapFsError } from '../utils/errors';
import {
  assertRealPathWithinRoot,
  isPathInsideRoot,
  isSamePath,
  resolveSafeChildPath,
  resolveStoragePath,
} from '../utils/paths';
import { validateEntryName, validateStorageDirectoryPath } from '../utils/validation';

export type ScratchEntryType = 'file' | 'directory';

export interface ScratchEntry {
  name: string;
  fullPath: string;
  relativePath: string;
  type: ScratchEntryType;
  isSymlink: boolean;
}

export interface DeleteInspection {
  exists: boolean;
  type: ScratchEntryType;
  isSymlink: boolean;
  isNonEmptyDirectory: boolean;
  childCount: number;
}

export interface DeleteOptions {
  recursive?: boolean;
}

/**
 * Pure filesystem storage manager for Scratch Files.
 * All operations are strictly constrained inside the configured scratch root directory.
 */
export class ScratchStorage {
  private rootPath: string;

  constructor(initialStoragePath?: string, homeDir?: string) {
    this.rootPath = resolveStoragePath(initialStoragePath, homeDir);
  }

  public getRootPath(): string {
    return this.rootPath;
  }

  /**
   * Switches to a new storage root path without moving, copying, or deleting existing files.
   * If initialization of the new directory fails, the previous rootPath is preserved.
   */
  public async setRootPath(newStoragePath: string, homeDir?: string): Promise<string> {
    const validation = validateStorageDirectoryPath(newStoragePath, homeDir);
    if (!validation.valid || !validation.resolvedPath) {
      throw new ScratchFileError(
        ScratchErrorCode.INVALID_STORAGE_PATH,
        validation.error ?? 'Invalid scratch storage directory path.',
        { targetPath: newStoragePath }
      );
    }

    const candidateRoot = validation.resolvedPath;
    await this.initializeDirectory(candidateRoot);
    this.rootPath = candidateRoot;
    return this.rootPath;
  }

  /**
   * Ensures the active scratch root directory exists and is readable and writable.
   */
  public async ensureInitialized(): Promise<void> {
    await this.initializeDirectory(this.rootPath);
  }

  /**
   * Checks whether a given filesystem path is strictly inside (or equal to) the scratch root.
   */
  public isInsideRoot(targetPath: string, allowEqual = false): boolean {
    return isPathInsideRoot(this.rootPath, targetPath, allowEqual);
  }

  /**
   * Checks whether a target path exists inside the scratch root.
   */
  public async exists(targetPath: string): Promise<boolean> {
    if (!this.isInsideRoot(targetPath, true)) {
      return false;
    }

    try {
      await fs.promises.lstat(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lists direct children of a directory inside the scratch root.
   * Folders are sorted first, then files, alphabetically (case-insensitive).
   */
  public async listDirectory(dirPath?: string): Promise<ScratchEntry[]> {
    await this.ensureInitialized();

    const targetDir = dirPath ? path.resolve(dirPath) : this.rootPath;
    await assertRealPathWithinRoot(this.rootPath, targetDir, true);

    const realRoot = await fs.promises.realpath(this.rootPath);

    let dirents: fs.Dirent[];
    try {
      dirents = await fs.promises.readdir(targetDir, { withFileTypes: true });
    } catch (err) {
      throw mapFsError(err, targetDir);
    }

    const entries: ScratchEntry[] = [];

    for (const dirent of dirents) {
      const fullPath = path.join(targetDir, dirent.name);
      const relativePath = path.relative(this.rootPath, fullPath);

      if (dirent.isSymbolicLink()) {
        // Resolve symlink safely: never allow directory traversal outside scratch root.
        try {
          const realTarget = await fs.promises.realpath(fullPath);
          if (!isPathInsideRoot(realRoot, realTarget, false)) {
            // Skip symlinks pointing outside the scratch root so the Explorer cannot escape.
            continue;
          }

          const stat = await fs.promises.stat(fullPath);
          if (stat.isDirectory()) {
            entries.push({
              name: dirent.name,
              fullPath,
              relativePath,
              type: 'directory',
              isSymlink: true,
            });
          } else if (stat.isFile()) {
            entries.push({
              name: dirent.name,
              fullPath,
              relativePath,
              type: 'file',
              isSymlink: true,
            });
          }
        } catch {
          // Broken symlink inside scratch root: surface as file entry so the user can inspect/delete it.
          entries.push({
            name: dirent.name,
            fullPath,
            relativePath,
            type: 'file',
            isSymlink: true,
          });
        }
        continue;
      }

      if (dirent.isDirectory()) {
        entries.push({
          name: dirent.name,
          fullPath,
          relativePath,
          type: 'directory',
          isSymlink: false,
        });
      } else if (dirent.isFile()) {
        entries.push({
          name: dirent.name,
          fullPath,
          relativePath,
          type: 'file',
          isSymlink: false,
        });
      }
    }

    entries.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'directory' ? -1 : 1;
      }
      return a.name.localeCompare(b.name, undefined, {
        sensitivity: 'base',
        numeric: true,
      });
    });

    return entries;
  }

  /**
   * Creates a real file on disk inside the scratch root (or parentDir).
   * Supports nested relative paths (e.g. "experiments/query.sql") and never overwrites existing files.
   */
  public async createFile(
    relativePath: string,
    parentDir?: string,
    initialContent = ''
  ): Promise<string> {
    await this.ensureInitialized();

    const targetPath = resolveSafeChildPath(this.rootPath, relativePath, parentDir);
    await assertRealPathWithinRoot(this.rootPath, targetPath, false);

    // Check if anything (file, folder, or symlink) already exists at targetPath
    if (await this.lstatExists(targetPath)) {
      throw new ScratchFileError(
        ScratchErrorCode.ALREADY_EXISTS,
        `A file or folder named "${path.basename(targetPath)}" already exists.`,
        { targetPath }
      );
    }

    const parentPath = path.dirname(targetPath);
    await this.ensureNestedDirectoryInsideRoot(parentPath);

    // Double-check parent realpath after creation
    await assertRealPathWithinRoot(this.rootPath, parentPath, true);

    try {
      // 'wx' flag fails atomically with EEXIST if another process created the file concurrently
      await fs.promises.writeFile(targetPath, initialContent, {
        encoding: 'utf8',
        flag: 'wx',
      });
    } catch (err) {
      throw mapFsError(err, targetPath);
    }

    return targetPath;
  }

  /**
   * Creates a uniquely named scratch file (e.g. scratch-1.txt, scratch-2.txt) inside parentDir or root.
   */
  public async createUniqueUntitledFile(
    parentDir?: string,
    extension = '.txt',
    prefix = 'scratch'
  ): Promise<string> {
    await this.ensureInitialized();

    const normalizedExt = extension.startsWith('.') || extension === '' ? extension : `.${extension}`;
    const baseDir = parentDir ? path.resolve(parentDir) : this.rootPath;
    await assertRealPathWithinRoot(this.rootPath, baseDir, true);

    for (let index = 1; index <= 10000; index++) {
      const candidateName = `${prefix}-${index}${normalizedExt}`;
      const candidatePath = resolveSafeChildPath(this.rootPath, candidateName, baseDir);
      if (!(await this.lstatExists(candidatePath))) {
        return this.createFile(candidateName, baseDir, '');
      }
    }

    throw new ScratchFileError(
      ScratchErrorCode.FS_ERROR,
      'Unable to allocate a unique untitled scratch filename.'
    );
  }

  /**
   * Creates a folder (including intermediate nested folders) inside the scratch root.
   * Rejects duplicates if the target folder already exists.
   */
  public async createFolder(relativePath: string, parentDir?: string): Promise<string> {
    await this.ensureInitialized();

    const targetPath = resolveSafeChildPath(this.rootPath, relativePath, parentDir);
    await assertRealPathWithinRoot(this.rootPath, targetPath, false);

    if (await this.lstatExists(targetPath)) {
      throw new ScratchFileError(
        ScratchErrorCode.ALREADY_EXISTS,
        `A file or folder named "${path.basename(targetPath)}" already exists.`,
        { targetPath }
      );
    }

    const parentPath = path.dirname(targetPath);
    await this.ensureNestedDirectoryInsideRoot(parentPath);
    await assertRealPathWithinRoot(this.rootPath, parentPath, true);

    try {
      await fs.promises.mkdir(targetPath);
    } catch (err) {
      throw mapFsError(err, targetPath);
    }

    return targetPath;
  }

  /**
   * Renames a file or folder inside the scratch root.
   */
  public async renameItem(targetPath: string, newName: string): Promise<string> {
    await this.ensureInitialized();

    const resolvedTarget = path.resolve(targetPath);
    if (!this.isInsideRoot(resolvedTarget, false)) {
      throw new ScratchFileError(
        ScratchErrorCode.PATH_TRAVERSAL,
        'Cannot rename items outside the configured scratch storage directory.',
        { targetPath: resolvedTarget }
      );
    }

    const trimmedName = newName.trim();
    const nameCheck = validateEntryName(trimmedName);
    if (!nameCheck.valid) {
      throw new ScratchFileError(
        ScratchErrorCode.INVALID_NAME,
        nameCheck.error ?? 'Invalid new name.',
        { targetPath: trimmedName }
      );
    }

    // Verify parent directory stays strictly inside scratch root
    const parentDir = path.dirname(resolvedTarget);
    await assertRealPathWithinRoot(this.rootPath, parentDir, true);

    // Ensure source actually exists (use lstat so symlinks can be renamed safely)
    try {
      await fs.promises.lstat(resolvedTarget);
    } catch (err) {
      throw mapFsError(err, resolvedTarget);
    }

    const destinationPath = resolveSafeChildPath(this.rootPath, trimmedName, parentDir);

    // Exact same name: no-op
    if (path.basename(resolvedTarget) === trimmedName) {
      return resolvedTarget;
    }

    const isCaseOnlyRename = isSamePath(resolvedTarget, destinationPath, 'win32');

    if (!isCaseOnlyRename && (await this.lstatExists(destinationPath))) {
      throw new ScratchFileError(
        ScratchErrorCode.ALREADY_EXISTS,
        `A file or folder named "${trimmedName}" already exists.`,
        { targetPath: destinationPath }
      );
    }

    try {
      if (isCaseOnlyRename) {
        // Two-step rename ensures case-only renames succeed reliably on case-insensitive filesystems
        const tempPath = path.join(
          parentDir,
          `.scratch-rename-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        );
        await fs.promises.rename(resolvedTarget, tempPath);
        try {
          await fs.promises.rename(tempPath, destinationPath);
        } catch (innerErr) {
          // Best-effort rollback if second step fails
          await fs.promises.rename(tempPath, resolvedTarget).catch(() => undefined);
          throw innerErr;
        }
      } else {
        await fs.promises.rename(resolvedTarget, destinationPath);
      }
    } catch (err) {
      throw mapFsError(err, destinationPath);
    }

    return destinationPath;
  }

  /**
   * Inspects an item prior to deletion so callers can prompt appropriately for non-empty folders.
   */
  public async inspectForDelete(targetPath: string): Promise<DeleteInspection> {
    await this.ensureInitialized();

    const resolvedTarget = path.resolve(targetPath);
    if (isSamePath(this.rootPath, resolvedTarget)) {
      throw new ScratchFileError(
        ScratchErrorCode.CANNOT_DELETE_ROOT,
        'Cannot delete the scratch storage root directory.',
        { targetPath: resolvedTarget }
      );
    }

    if (!this.isInsideRoot(resolvedTarget, false)) {
      throw new ScratchFileError(
        ScratchErrorCode.PATH_TRAVERSAL,
        'Cannot inspect or delete items outside the configured scratch storage directory.',
        { targetPath: resolvedTarget }
      );
    }

    await assertRealPathWithinRoot(this.rootPath, path.dirname(resolvedTarget), true);

    let stat: fs.Stats;
    try {
      stat = await fs.promises.lstat(resolvedTarget);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          exists: false,
          type: 'file',
          isSymlink: false,
          isNonEmptyDirectory: false,
          childCount: 0,
        };
      }
      throw mapFsError(err, resolvedTarget);
    }

    if (stat.isSymbolicLink()) {
      return {
        exists: true,
        type: 'file',
        isSymlink: true,
        isNonEmptyDirectory: false,
        childCount: 0,
      };
    }

    if (stat.isDirectory()) {
      const children = await fs.promises.readdir(resolvedTarget);
      return {
        exists: true,
        type: 'directory',
        isSymlink: false,
        isNonEmptyDirectory: children.length > 0,
        childCount: children.length,
      };
    }

    return {
      exists: true,
      type: 'file',
      isSymlink: false,
      isNonEmptyDirectory: false,
      childCount: 0,
    };
  }

  /**
   * Safely deletes a file, symlink, or folder inside the scratch root.
   * Never follows symlinks during recursive deletion and never deletes outside the root.
   */
  public async deleteItem(targetPath: string, options: DeleteOptions = {}): Promise<void> {
    await this.ensureInitialized();

    const resolvedTarget = path.resolve(targetPath);

    if (isSamePath(this.rootPath, resolvedTarget)) {
      throw new ScratchFileError(
        ScratchErrorCode.CANNOT_DELETE_ROOT,
        'Cannot delete the scratch storage root directory.',
        { targetPath: resolvedTarget }
      );
    }

    if (!this.isInsideRoot(resolvedTarget, false)) {
      throw new ScratchFileError(
        ScratchErrorCode.PATH_TRAVERSAL,
        'Cannot delete items outside the configured scratch storage directory.',
        { targetPath: resolvedTarget }
      );
    }

    // Verify parent directory canonical path is strictly inside root
    await assertRealPathWithinRoot(this.rootPath, path.dirname(resolvedTarget), true);

    let stat: fs.Stats;
    try {
      stat = await fs.promises.lstat(resolvedTarget);
    } catch (err) {
      throw mapFsError(err, resolvedTarget);
    }

    // For symlinks, unlink ONLY the link itself — never follow into external targets
    if (stat.isSymbolicLink() || stat.isFile()) {
      try {
        await fs.promises.unlink(resolvedTarget);
      } catch (err) {
        throw mapFsError(err, resolvedTarget);
      }
      return;
    }

    if (stat.isDirectory()) {
      // Ensure this real directory itself is inside the real root
      const realRoot = await fs.promises.realpath(this.rootPath);
      const realDir = await fs.promises.realpath(resolvedTarget);
      if (!isPathInsideRoot(realRoot, realDir, false)) {
        throw new ScratchFileError(
          ScratchErrorCode.SYMLINK_ESCAPE,
          'Refusing to delete a directory outside the scratch storage root.',
          { targetPath: resolvedTarget }
        );
      }

      const entries = await fs.promises.readdir(resolvedTarget);
      if (entries.length > 0 && !options.recursive) {
        throw new ScratchFileError(
          ScratchErrorCode.NOT_EMPTY,
          `Folder "${path.basename(resolvedTarget)}" is not empty. Recursive confirmation is required.`,
          { targetPath: resolvedTarget }
        );
      }

      await this.safeDeleteDirectoryRecursive(resolvedTarget, realRoot);
      return;
    }

    try {
      await fs.promises.unlink(resolvedTarget);
    } catch (err) {
      throw mapFsError(err, resolvedTarget);
    }
  }

  /**
   * Verifies that a file path is safe to open in VS Code (inside root and not an escaping symlink).
   */
  public async validateFileForOpen(targetPath: string): Promise<string> {
    await this.ensureInitialized();
    const resolvedTarget = path.resolve(targetPath);
    await assertRealPathWithinRoot(this.rootPath, resolvedTarget, false);

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(resolvedTarget);
    } catch (err) {
      throw mapFsError(err, resolvedTarget);
    }

    if (stat.isDirectory()) {
      throw new ScratchFileError(
        ScratchErrorCode.IS_DIRECTORY,
        `"${path.basename(resolvedTarget)}" is a folder and cannot be opened as a text file.`,
        { targetPath: resolvedTarget }
      );
    }

    return resolvedTarget;
  }

  private async initializeDirectory(dirPath: string): Promise<void> {
    try {
      await fs.promises.mkdir(dirPath, { recursive: true });
    } catch (err) {
      throw mapFsError(err, dirPath);
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(dirPath);
    } catch (err) {
      throw mapFsError(err, dirPath);
    }

    if (!stat.isDirectory()) {
      throw new ScratchFileError(
        ScratchErrorCode.INVALID_STORAGE_PATH,
        `Configured scratch storage path "${dirPath}" exists, but is a file rather than a folder.`,
        { targetPath: dirPath }
      );
    }

    try {
      await fs.promises.access(dirPath, fs.constants.R_OK | fs.constants.W_OK);
    } catch (err) {
      throw mapFsError(err, dirPath);
    }
  }

  private async ensureNestedDirectoryInsideRoot(targetDir: string): Promise<void> {
    const resolvedDir = path.resolve(targetDir);
    if (isSamePath(this.rootPath, resolvedDir)) {
      return;
    }

    if (!this.isInsideRoot(resolvedDir, false)) {
      throw new ScratchFileError(
        ScratchErrorCode.PATH_TRAVERSAL,
        'Target folder escapes the configured scratch storage directory.',
        { targetPath: resolvedDir }
      );
    }

    const relative = path.relative(this.rootPath, resolvedDir);
    const segments = relative.split(path.sep).filter((s) => s.length > 0);

    let current = this.rootPath;
    for (const segment of segments) {
      current = path.join(current, segment);
      try {
        const stat = await fs.promises.lstat(current);
        if (stat.isSymbolicLink()) {
          // Verify symlink resolves inside root and points to a directory
          await assertRealPathWithinRoot(this.rootPath, current, false);
          const realStat = await fs.promises.stat(current);
          if (!realStat.isDirectory()) {
            throw new ScratchFileError(
              ScratchErrorCode.IS_FILE,
              `Cannot create inside "${segment}" because it is a file, not a folder.`,
              { targetPath: current }
            );
          }
        } else if (!stat.isDirectory()) {
          throw new ScratchFileError(
            ScratchErrorCode.IS_FILE,
            `Cannot create inside "${segment}" because a file with that name already exists.`,
            { targetPath: current }
          );
        }
      } catch (err) {
        if (err instanceof ScratchFileError) {
          throw err;
        }
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          try {
            await fs.promises.mkdir(current);
          } catch (mkdirErr) {
            throw mapFsError(mkdirErr, current);
          }
        } else {
          throw mapFsError(err, current);
        }
      }
    }
  }

  private async safeDeleteDirectoryRecursive(dirPath: string, realRoot: string): Promise<void> {
    const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      const childPath = path.join(dirPath, entry.name);
      const childStat = await fs.promises.lstat(childPath);

      if (childStat.isSymbolicLink()) {
        // Unlink symlinks directly — NEVER recurse into symlink targets
        await fs.promises.unlink(childPath);
      } else if (childStat.isDirectory()) {
        const realChild = await fs.promises.realpath(childPath);
        if (!isPathInsideRoot(realRoot, realChild, false)) {
          throw new ScratchFileError(
            ScratchErrorCode.SYMLINK_ESCAPE,
            'Aborted recursive deletion: detected directory outside scratch storage root.',
            { targetPath: childPath }
          );
        }
        await this.safeDeleteDirectoryRecursive(childPath, realRoot);
      } else {
        await fs.promises.unlink(childPath);
      }
    }

    await fs.promises.rmdir(dirPath);
  }

  private async lstatExists(targetPath: string): Promise<boolean> {
    try {
      await fs.promises.lstat(targetPath);
      return true;
    } catch {
      return false;
    }
  }
}
