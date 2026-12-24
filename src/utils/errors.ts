export enum ScratchErrorCode {
  INVALID_NAME = 'INVALID_NAME',
  PATH_TRAVERSAL = 'PATH_TRAVERSAL',
  ALREADY_EXISTS = 'ALREADY_EXISTS',
  NOT_FOUND = 'NOT_FOUND',
  PERMISSION_DENIED = 'PERMISSION_DENIED',
  INVALID_STORAGE_PATH = 'INVALID_STORAGE_PATH',
  SYMLINK_ESCAPE = 'SYMLINK_ESCAPE',
  IS_DIRECTORY = 'IS_DIRECTORY',
  IS_FILE = 'IS_FILE',
  NOT_EMPTY = 'NOT_EMPTY',
  CANNOT_DELETE_ROOT = 'CANNOT_DELETE_ROOT',
  FS_ERROR = 'FS_ERROR',
}

export class ScratchFileError extends Error {
  public readonly code: ScratchErrorCode;
  public readonly targetPath?: string;

  constructor(
    code: ScratchErrorCode,
    message: string,
    options?: { targetPath?: string; cause?: unknown }
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = 'ScratchFileError';
    this.code = code;
    this.targetPath = options?.targetPath;
  }
}

export function isNodeErrnoException(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && typeof (err as NodeJS.ErrnoException).code === 'string';
}

export function mapFsError(err: unknown, targetPath?: string): ScratchFileError {
  if (err instanceof ScratchFileError) {
    return err;
  }

  if (isNodeErrnoException(err)) {
    const location = targetPath ? ` ("${targetPath}")` : '';
    switch (err.code) {
      case 'EACCES':
      case 'EPERM':
        return new ScratchFileError(
          ScratchErrorCode.PERMISSION_DENIED,
          `Permission denied while accessing${location || ' the filesystem'}. Check directory permissions.`,
          { targetPath, cause: err }
        );
      case 'ENOENT':
        return new ScratchFileError(
          ScratchErrorCode.NOT_FOUND,
          `File or folder not found${location}.`,
          { targetPath, cause: err }
        );
      case 'EEXIST':
        return new ScratchFileError(
          ScratchErrorCode.ALREADY_EXISTS,
          `A file or folder already exists at that location${location}.`,
          { targetPath, cause: err }
        );
      case 'EISDIR':
        return new ScratchFileError(
          ScratchErrorCode.IS_DIRECTORY,
          `Expected a file, but found a folder${location}.`,
          { targetPath, cause: err }
        );
      case 'ENOTDIR':
        return new ScratchFileError(
          ScratchErrorCode.IS_FILE,
          `Expected a folder, but found a file${location}.`,
          { targetPath, cause: err }
        );
      case 'ENOTEMPTY':
        return new ScratchFileError(
          ScratchErrorCode.NOT_EMPTY,
          `Folder is not empty${location}.`,
          { targetPath, cause: err }
        );
      case 'ENAMETOOLONG':
        return new ScratchFileError(
          ScratchErrorCode.INVALID_NAME,
          `The file or folder name is too long for the filesystem.`,
          { targetPath, cause: err }
        );
      case 'EROFS':
        return new ScratchFileError(
          ScratchErrorCode.PERMISSION_DENIED,
          `The target filesystem is read-only${location}.`,
          { targetPath, cause: err }
        );
      case 'ENOSPC':
        return new ScratchFileError(
          ScratchErrorCode.FS_ERROR,
          `No disk space left on device${location}.`,
          { targetPath, cause: err }
        );
      default:
        return new ScratchFileError(
          ScratchErrorCode.FS_ERROR,
          `Filesystem error (${err.code})${location}: ${err.message}`,
          { targetPath, cause: err }
        );
    }
  }

  const message = err instanceof Error ? err.message : String(err);
  return new ScratchFileError(ScratchErrorCode.FS_ERROR, message, { targetPath, cause: err });
}

export function getErrorMessage(err: unknown): string {
  if (err instanceof ScratchFileError) {
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}
