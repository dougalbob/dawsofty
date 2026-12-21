import path from 'node:path';
import { getBackupDirectory } from './backup.js';
import { isArchiveFile } from './scanner.js';

const ARCHIVE_GROUP_PREFIX = '@archive-group-';

function normalizeBaseUrl(rawValue = process.env.SOUNDVAULT_DOWNLOAD_BASE_URL) {
  const trimmed = (rawValue || '').trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    if (url.username || url.password || url.search || url.hash) return '';
    const pathname = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${pathname}`;
  } catch {
    return '';
  }
}

function normalizeSafePosixPath(value) {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.includes('\0')) return null;
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.startsWith('.'))) {
    return null;
  }
  return segments.join('/');
}

function backupPrefixInLibrary() {
  const libraryRoot = (process.env.SOUNDVAULT_LIBRARY_PATH || '').trim();
  if (!libraryRoot) return null;
  const resolvedRoot = path.resolve(libraryRoot);
  const resolvedBackup = getBackupDirectory();
  const relative = path.relative(resolvedRoot, resolvedBackup);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
  return relative.split(path.sep).join('/').toLowerCase();
}

function isInsideBackupFolder(relativeFilePath, backupPrefix) {
  if (!backupPrefix) return false;
  const lower = relativeFilePath.toLowerCase();
  return lower === backupPrefix || lower.startsWith(`${backupPrefix}/`);
}

export function resolveLibraryFilePath(productRelativePath, files, file) {
  if (typeof productRelativePath !== 'string' || !productRelativePath) return null;
  const fileRelative = typeof file?.relativePath === 'string' && file.relativePath ? file.relativePath : file?.name;
  const safeFileRelative = normalizeSafePosixPath(fileRelative);
  if (!safeFileRelative) return null;

  const baseName = path.posix.basename(productRelativePath);
  let resolved;
  if (baseName.startsWith(ARCHIVE_GROUP_PREFIX)) {
    const parentDir = path.posix.dirname(productRelativePath);
    if (parentDir === '.') {
      resolved = safeFileRelative;
    } else {
      const safeParent = normalizeSafePosixPath(parentDir);
      if (!safeParent) return null;
      resolved = `${safeParent}/${safeFileRelative}`;
    }
  } else {
    const safeProductPath = normalizeSafePosixPath(productRelativePath);
    if (!safeProductPath) return null;
    const isLooseFileProduct =
      Array.isArray(files) &&
      files.length === 1 &&
      safeFileRelative === file?.name &&
      baseName === file?.name;
    resolved = isLooseFileProduct ? safeProductPath : `${safeProductPath}/${safeFileRelative}`;
  }

  return normalizeSafePosixPath(resolved);
}

export function buildArchiveDownloadUrl(productRelativePath, files, file, options = {}) {
  const baseUrl = normalizeBaseUrl(
    Object.hasOwn(options, 'baseUrl') ? options.baseUrl : process.env.SOUNDVAULT_DOWNLOAD_BASE_URL
  );
  if (!baseUrl) return '';
  if (!file?.name || !isArchiveFile(file.name)) return '';

  const resolvedPath = resolveLibraryFilePath(productRelativePath, files, file);
  if (!resolvedPath) return '';

  const backupPrefix = Object.hasOwn(options, 'backupPrefix') ? options.backupPrefix : backupPrefixInLibrary();
  if (isInsideBackupFolder(resolvedPath, backupPrefix)) return '';

  const encodedPath = resolvedPath.split('/').map((segment) => encodeURIComponent(segment)).join('/');
  return `${baseUrl}/${encodedPath}?dl`;
}

export function attachDownloadUrls(productRelativePath, files, options = {}) {
  if (!Array.isArray(files)) return [];
  const baseUrl = normalizeBaseUrl(
    Object.hasOwn(options, 'baseUrl') ? options.baseUrl : process.env.SOUNDVAULT_DOWNLOAD_BASE_URL
  );
  if (!baseUrl) return files;

  const backupPrefix = Object.hasOwn(options, 'backupPrefix') ? options.backupPrefix : backupPrefixInLibrary();
  return files.map((file) => {
    const downloadUrl = buildArchiveDownloadUrl(productRelativePath, files, file, { baseUrl, backupPrefix });
    return downloadUrl ? { ...file, downloadUrl } : file;
  });
}
