import * as path from 'path';
import { expandHomePath } from './paths';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface RelativePathValidationResult extends ValidationResult {
  segments?: string[];
}

export interface StoragePathValidationResult extends ValidationResult {
  resolvedPath?: string;
}

const MAX_SEGMENT_LENGTH = 255;

// Disallow characters invalid on Windows/macOS/Linux for cross-platform safety
const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/;

// Windows reserved device names (case-insensitive, with or without extension)
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// Windows drive prefix like C:, D:\, etc.
const WINDOWS_DRIVE_PREFIX = /^[a-zA-Z]:/;

/**
 * Validates a single file or folder name (no path separators allowed).
 */
export function validateEntryName(name: string): ValidationResult {
  if (typeof name !== 'string' || name.length === 0) {
    return { valid: false, error: 'Name cannot be empty.' };
  }

  if (name.trim().length === 0) {
    return { valid: false, error: 'Name cannot consist only of whitespace.' };
  }

  if (name === '.' || name === '..') {
    return { valid: false, error: 'Name cannot be "." or "..".' };
  }

  if (name.includes('/') || name.includes('\\')) {
    return { valid: false, error: 'Name cannot contain path separators ("/" or "\\").' };
  }

  if (INVALID_FILENAME_CHARS.test(name)) {
    return {
      valid: false,
      error: 'Name contains invalid characters (< > : " / \\ | ? * or control characters).',
    };
  }

  if (name.endsWith('.') || name.endsWith(' ')) {
    return { valid: false, error: 'Name cannot end with a space or a period.' };
  }

  if (WINDOWS_RESERVED_NAMES.test(name)) {
    return { valid: false, error: `"${name}" is a reserved operating system filename.` };
  }

  if (name.length > MAX_SEGMENT_LENGTH) {
    return {
      valid: false,
      error: `Name cannot exceed ${MAX_SEGMENT_LENGTH} characters.`,
    };
  }

  return { valid: true };
}

/**
 * Validates a relative scratch path such as "experiment.ts" or "experiments/sql/query.sql".
 * Rejects absolute paths, drive prefixes, UNC paths, traversal segments, and invalid filenames.
 */
export function validateRelativePath(input: string): RelativePathValidationResult {
  if (typeof input !== 'string') {
    return { valid: false, error: 'Path must be a string.' };
  }

  if (input.includes('\0')) {
    return { valid: false, error: 'Path cannot contain null bytes.' };
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: 'Path cannot be empty.' };
  }

  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\') ||
    trimmed.startsWith('~') ||
    WINDOWS_DRIVE_PREFIX.test(trimmed) ||
    path.isAbsolute(trimmed)
  ) {
    return {
      valid: false,
      error: 'Path must be relative to the scratch directory (absolute paths are not allowed).',
    };
  }

  if (trimmed.endsWith('/') || trimmed.endsWith('\\')) {
    return { valid: false, error: 'Path cannot end with a path separator.' };
  }

  const rawSegments = trimmed.split(/[/\\]/);
  const segments: string[] = [];

  for (const segment of rawSegments) {
    if (segment.length === 0) {
      return { valid: false, error: 'Path cannot contain empty segments (e.g., "//").' };
    }

    if (segment === '.' || segment === '..') {
      return { valid: false, error: 'Path traversal ("." or "..") is not allowed.' };
    }

    const segmentCheck = validateEntryName(segment);
    if (!segmentCheck.valid) {
      return { valid: false, error: segmentCheck.error };
    }

    segments.push(segment);
  }

  return { valid: true, segments };
}

/**
 * Checks whether a path string looks absolute on either POSIX or Windows.
 */
function isAbsoluteOnAnyPlatform(p: string): boolean {
  return path.isAbsolute(p) || p.startsWith('/') || p.startsWith('\\\\') || WINDOWS_DRIVE_PREFIX.test(p);
}

/**
 * Validates a user-configured storage directory path.
 */
export function validateStorageDirectoryPath(
  rawPath: string,
  homeDir?: string
): StoragePathValidationResult {
  if (typeof rawPath !== 'string') {
    return { valid: false, error: 'Storage path must be a string.' };
  }

  if (rawPath.includes('\0') || /[\x00-\x1f]/.test(rawPath)) {
    return { valid: false, error: 'Storage path contains invalid control characters.' };
  }

  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: 'Storage path cannot be empty.' };
  }

  // Reject ambiguous ~user syntax
  if (trimmed.startsWith('~') && trimmed.length > 1 && trimmed[1] !== '/' && trimmed[1] !== '\\') {
    return {
      valid: false,
      error: 'Only "~/" or "~\\" home directory prefixes are supported.',
    };
  }

  const expanded = expandHomePath(trimmed, homeDir);

  if (!isAbsoluteOnAnyPlatform(expanded)) {
    return {
      valid: false,
      error: 'Storage location must be an absolute path or start with "~/".',
    };
  }

  const resolvedPath = path.resolve(expanded);
  const parsed = path.parse(resolvedPath);
  if (resolvedPath === parsed.root) {
    return {
      valid: false,
      error: 'Filesystem root cannot be used as the scratch storage directory.',
    };
  }

  return { valid: true, resolvedPath };
}
