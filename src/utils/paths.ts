import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ScratchErrorCode, ScratchFileError } from './errors';
import { validateRelativePath } from './validation';

export const DEFAULT_STORAGE_SETTING = '~/.vscode-scratch';

/**
 * Expands leading "~", "~/", or "~\\" to the user's home directory.
 */
export function expandHomePath(inputPath: string, homeDir?: string): string {
  const trimmed = inputPath.trim();
  const resolvedHome = homeDir ?? os.homedir();

  if (trimmed === '~') {
    return resolvedHome;
  }

  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const rest = trimmed.slice(2);
    return path.join(resolvedHome, rest);
  }

  return trimmed;
}

/**
 * Resolves a configured storage location (or default ~/.vscode-scratch) to a normalized absolute path.
 */
export function resolveStoragePath(configuredPath?: string, homeDir?: string): string {
  const raw =
    configuredPath && configuredPath.trim().length > 0
      ? configuredPath.trim()
      : DEFAULT_STORAGE_SETTING;

  const expanded = expandHomePath(raw, homeDir);
  return path.resolve(expanded);
}

/**
 * Formats an absolute path for display, replacing a leading home directory with "~".
 */
export function formatDisplayPath(fullPath: string, homeDir?: string): string {
  const resolvedHome = path.resolve(homeDir ?? os.homedir());
  const resolvedTarget = path.resolve(fullPath);

  if (isSamePath(resolvedHome, resolvedTarget)) {
    return '~';
  }

  if (isPathInsideRoot(resolvedHome, resolvedTarget, false)) {
    const rel = path.relative(resolvedHome, resolvedTarget);
    return `~${path.sep}${rel}`;
  }

  return resolvedTarget;
}

/**
 * Normalizes a path for equality and containment checks across Windows and POSIX.
 */
export function normalizeForComparison(
  targetPath: string,
  platform: NodeJS.Platform = process.platform
): string {
  let resolved = path.resolve(targetPath);
  const root = path.parse(resolved).root;
  while (resolved.length > root.length && (resolved.endsWith('/') || resolved.endsWith('\\'))) {
    resolved = resolved.slice(0, -1);
  }
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Compares two paths for equality (case-insensitive on Windows).
 */
export function isSamePath(
  pathA: string,
  pathB: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  return normalizeForComparison(pathA, platform) === normalizeForComparison(pathB, platform);
}

/**
 * Returns true if targetPath is strictly inside rootPath (or equal when allowEqual is true).
 */
export function isPathInsideRoot(
  rootPath: string,
  targetPath: string,
  allowEqual = false,
  platform: NodeJS.Platform = process.platform
): boolean {
  const normalizedRoot = normalizeForComparison(rootPath, platform);
  const normalizedTarget = normalizeForComparison(targetPath, platform);

  if (normalizedRoot === normalizedTarget) {
    return allowEqual;
  }

  const relative = path.relative(normalizedRoot, normalizedTarget);
  if (relative === '') {
    return allowEqual;
  }

  if (
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    relative.startsWith('../') ||
    relative.startsWith('..\\') ||
    path.isAbsolute(relative)
  ) {
    return false;
  }

  return true;
}

/**
 * Resolves a validated relative path inside rootPath (or an optional baseDir inside rootPath).
 * Throws ScratchFileError(PATH_TRAVERSAL | INVALID_NAME) on any violation.
 */
export function resolveSafeChildPath(
  rootPath: string,
  relativePath: string,
  baseDir?: string
): string {
  const resolvedRoot = path.resolve(rootPath);
  const effectiveBase = baseDir ? path.resolve(baseDir) : resolvedRoot;

  if (!isPathInsideRoot(resolvedRoot, effectiveBase, true)) {
    throw new ScratchFileError(
      ScratchErrorCode.PATH_TRAVERSAL,
      'Operation base directory is outside the configured scratch storage root.',
      { targetPath: effectiveBase }
    );
  }

  const validation = validateRelativePath(relativePath);
  if (!validation.valid || !validation.segments) {
    const isTraversal =
      relativePath.includes('..') ||
      relativePath.startsWith('/') ||
      relativePath.startsWith('\\') ||
      /^[a-zA-Z]:/.test(relativePath);
    throw new ScratchFileError(
      isTraversal ? ScratchErrorCode.PATH_TRAVERSAL : ScratchErrorCode.INVALID_NAME,
      validation.error ?? 'Invalid scratch path.',
      { targetPath: relativePath }
    );
  }

  const candidate = path.resolve(effectiveBase, ...validation.segments);

  if (!isPathInsideRoot(resolvedRoot, candidate, false)) {
    throw new ScratchFileError(
      ScratchErrorCode.PATH_TRAVERSAL,
      'Resolved path escapes the configured scratch storage root.',
      { targetPath: candidate }
    );
  }

  return candidate;
}

/**
 * Resolves symlinks on the nearest existing ancestor (or the target itself when it exists)
 * and verifies that the canonical real path remains inside the canonical scratch root.
 */
export async function assertRealPathWithinRoot(
  rootPath: string,
  targetPath: string,
  allowEqual = false
): Promise<string> {
  const resolvedRoot = path.resolve(rootPath);
  const resolvedTarget = path.resolve(targetPath);

  if (!isPathInsideRoot(resolvedRoot, resolvedTarget, allowEqual)) {
    throw new ScratchFileError(
      ScratchErrorCode.PATH_TRAVERSAL,
      'Path is outside the configured scratch storage directory.',
      { targetPath: resolvedTarget }
    );
  }

  const realRoot = await fs.promises.realpath(resolvedRoot);

  // Walk up until we find an existing filesystem entry to canonicalize
  let probe = resolvedTarget;
  const pendingSegments: string[] = [];

  while (true) {
    try {
      const realProbe = await fs.promises.realpath(probe);
      const isDirectTarget = pendingSegments.length === 0;
      const within = isPathInsideRoot(
        realRoot,
        realProbe,
        isDirectTarget ? allowEqual : true
      );

      if (!within) {
        throw new ScratchFileError(
          ScratchErrorCode.SYMLINK_ESCAPE,
          'Symbolic link points outside the configured scratch storage directory.',
          { targetPath: resolvedTarget }
        );
      }

      const finalRealPath =
        pendingSegments.length > 0
          ? path.resolve(realProbe, ...pendingSegments.reverse())
          : realProbe;

      if (!isPathInsideRoot(realRoot, finalRealPath, allowEqual)) {
        throw new ScratchFileError(
          ScratchErrorCode.SYMLINK_ESCAPE,
          'Resolved real path escapes the configured scratch storage directory.',
          { targetPath: resolvedTarget }
        );
      }

      return finalRealPath;
    } catch (err) {
      if (err instanceof ScratchFileError) {
        throw err;
      }

      const errno = err as NodeJS.ErrnoException;
      if (errno.code !== 'ENOENT') {
        throw err;
      }

      const parent = path.dirname(probe);
      if (parent === probe) {
        throw new ScratchFileError(
          ScratchErrorCode.PATH_TRAVERSAL,
          'Unable to verify path within scratch storage directory.',
          { targetPath: resolvedTarget }
        );
      }

      pendingSegments.push(path.basename(probe));
      probe = parent;
    }
  }
}
