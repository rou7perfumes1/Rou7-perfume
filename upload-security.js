(function (root) {
  'use strict';

  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

  const ALLOWED_IMAGE_MIMES = Object.freeze({
    'image/png': { canonicalMime: 'image/png', ext: 'png', allowedExts: ['png'] },
    'image/jpeg': { canonicalMime: 'image/jpeg', ext: 'jpg', allowedExts: ['jpg', 'jpeg'] },
    'image/jpg': { canonicalMime: 'image/jpeg', ext: 'jpg', allowedExts: ['jpg', 'jpeg'] },
    'image/webp': { canonicalMime: 'image/webp', ext: 'webp', allowedExts: ['webp'] },
    'image/gif': { canonicalMime: 'image/gif', ext: 'gif', allowedExts: ['gif'] },
  });

  const ALLOWED_EXTS = Object.freeze(['png', 'jpg', 'jpeg', 'webp', 'gif']);
  const DANGEROUS_SEGMENT_RE = /\.(?:php\d*|phtml|phar|html?|xhtml|svg|js|mjs|cjs|ts|exe|dll|bat|cmd|ps1|sh|asp|aspx|jsp|cgi|pl|py|rb)\./i;
  const SAFE_STORAGE_PATH_RE = /^[a-z0-9_-]{3,120}\.(png|jpe?g|webp|gif)$/i;

  function formatUploadError(code, fallbackAr) {
    const messages = {
      NO_FILE: 'لم يتم اختيار ملف.',
      EMPTY_FILE: 'الملف فارغ ولا يمكن رفعه.',
      FILE_TOO_LARGE: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).',
      INVALID_NAME: 'اسم الملف غير صالح أو يحتوي على امتداد مزدوج محظور.',
      UNSUPPORTED_TYPE: 'يُسمح فقط برفع صور PNG و JPG و WEBP و GIF (ملفات SVG والمستندات محظورة).',
      MAGIC_MISMATCH: 'محتوى الملف الفعلي لا يطابق صورة صالحة أو يختلف عن امتداده.',
      UNSAFE_PATH: 'مسار التخزين غير آمن أو غير مصرح به.',
    };
    return messages[code] || fallbackAr || 'ملف غير صالح.';
  }

  function detectRasterImageFromBytes(inputBytes) {
    if (!inputBytes) return null;
    const bytes = inputBytes instanceof Uint8Array
      ? inputBytes
      : (inputBytes instanceof ArrayBuffer ? new Uint8Array(inputBytes) : null);
    if (!bytes || bytes.length < 4) return null;

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47 &&
      bytes[4] === 0x0D && bytes[5] === 0x0A && bytes[6] === 0x1A && bytes[7] === 0x0A
    ) {
      return { mime: 'image/png', ext: 'png', allowedExts: ['png'] };
    }

    // JPEG: FF D8 FF
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) {
      return { mime: 'image/jpeg', ext: 'jpg', allowedExts: ['jpg', 'jpeg'] };
    }

    // GIF87a / GIF89a: 47 49 46 38 (37|39) 61
    if (
      bytes.length >= 6 &&
      bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61
    ) {
      return { mime: 'image/gif', ext: 'gif', allowedExts: ['gif'] };
    }

    // WebP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return { mime: 'image/webp', ext: 'webp', allowedExts: ['webp'] };
    }

    return null;
  }

  function parseAndValidateFileName(filename) {
    if (typeof filename !== 'string') return { ok: false, errorCode: 'INVALID_NAME' };
    const trimmed = filename.trim();
    if (
      !trimmed ||
      trimmed.length > 200 ||
      /[\x00-\x1f\x7f/\\<>:"|?*]/.test(trimmed) ||
      trimmed.includes('..') ||
      trimmed.startsWith('.')
    ) {
      return { ok: false, errorCode: 'INVALID_NAME' };
    }
    if (DANGEROUS_SEGMENT_RE.test(trimmed)) {
      return { ok: false, errorCode: 'INVALID_NAME' };
    }

    const lastDot = trimmed.lastIndexOf('.');
    if (lastDot <= 0 || lastDot === trimmed.length - 1) {
      return { ok: false, errorCode: 'UNSUPPORTED_TYPE' };
    }
    const ext = trimmed.slice(lastDot + 1).toLowerCase();
    if (!ALLOWED_EXTS.includes(ext)) {
      return { ok: false, errorCode: 'UNSUPPORTED_TYPE' };
    }
    return { ok: true, ext };
  }

  function randomHexToken(byteLen = 8) {
    const cryptoObj = root?.crypto || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
      return cryptoObj.randomUUID().replace(/-/g, '').slice(0, byteLen * 2);
    }
    if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
      const buf = new Uint8Array(byteLen);
      cryptoObj.getRandomValues(buf);
      return Array.from(buf, b => b.toString(16).padStart(2, '0')).join('');
    }
    try {
      const nodeCrypto = require('node:crypto');
      return nodeCrypto.randomBytes(byteLen).toString('hex');
    } catch (_) {
      return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
  }

  function buildSafeStorageFilename(prefix, ext) {
    const cleanExt = String(ext || '').toLowerCase();
    const canonicalExt = cleanExt === 'jpeg' ? 'jpg' : cleanExt;
    if (!['png', 'jpg', 'webp', 'gif'].includes(canonicalExt)) {
      throw new Error(formatUploadError('UNSUPPORTED_TYPE'));
    }
    const cleanPrefix = String(prefix || 'rooh')
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'rooh';
    const token = randomHexToken(8);
    const filename = `${cleanPrefix}_${Date.now()}_${token}.${canonicalExt}`;
    if (!SAFE_STORAGE_PATH_RE.test(filename)) {
      throw new Error(formatUploadError('UNSAFE_PATH'));
    }
    return filename;
  }

  async function readHeaderBytes(file, headerLength = 16) {
    if (!file) return null;
    if (file._mockBytes) {
      return file._mockBytes instanceof Uint8Array
        ? file._mockBytes.slice(0, headerLength)
        : new Uint8Array(file._mockBytes).slice(0, headerLength);
    }
    if (typeof file.slice === 'function') {
      const chunk = file.slice(0, headerLength);
      if (chunk && typeof chunk.arrayBuffer === 'function') {
        return new Uint8Array(await chunk.arrayBuffer());
      }
    }
    if (typeof file.arrayBuffer === 'function') {
      const full = new Uint8Array(await file.arrayBuffer());
      return full.slice(0, headerLength);
    }
    return null;
  }

  async function validateImageFile(file, options = {}) {
    if (!file || typeof file !== 'object') {
      return { ok: false, errorCode: 'NO_FILE', message: formatUploadError('NO_FILE') };
    }
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_UPLOAD_BYTES;
    const size = Number(file.size);
    if (!Number.isFinite(size) || size <= 0) {
      return { ok: false, errorCode: 'EMPTY_FILE', message: formatUploadError('EMPTY_FILE') };
    }
    if (size > maxBytes) {
      return { ok: false, errorCode: 'FILE_TOO_LARGE', message: formatUploadError('FILE_TOO_LARGE') };
    }

    const nameCheck = parseAndValidateFileName(file.name);
    if (!nameCheck.ok) {
      return {
        ok: false,
        errorCode: nameCheck.errorCode,
        message: formatUploadError(nameCheck.errorCode),
      };
    }

    const declaredMimeRaw = String(file.type || '').trim().toLowerCase();
    const allowedMimeInfo = declaredMimeRaw ? ALLOWED_IMAGE_MIMES[declaredMimeRaw] : null;
    if (declaredMimeRaw && !allowedMimeInfo) {
      return { ok: false, errorCode: 'UNSUPPORTED_TYPE', message: formatUploadError('UNSUPPORTED_TYPE') };
    }
    if (allowedMimeInfo && !allowedMimeInfo.allowedExts.includes(nameCheck.ext)) {
      return { ok: false, errorCode: 'MAGIC_MISMATCH', message: formatUploadError('MAGIC_MISMATCH') };
    }

    const headerBytes = await readHeaderBytes(file, 16);
    const detected = detectRasterImageFromBytes(headerBytes);
    if (!detected) {
      return { ok: false, errorCode: 'MAGIC_MISMATCH', message: formatUploadError('MAGIC_MISMATCH') };
    }

    if (allowedMimeInfo && allowedMimeInfo.canonicalMime !== detected.mime) {
      return { ok: false, errorCode: 'MAGIC_MISMATCH', message: formatUploadError('MAGIC_MISMATCH') };
    }
    if (!detected.allowedExts.includes(nameCheck.ext)) {
      return { ok: false, errorCode: 'MAGIC_MISMATCH', message: formatUploadError('MAGIC_MISMATCH') };
    }

    const safeFilename = buildSafeStorageFilename(options.prefix || 'rooh', detected.ext);
    return {
      ok: true,
      mime: detected.mime,
      ext: detected.ext,
      size,
      safeFilename,
    };
  }

  function validateStorageUploadRequest(filePath, contentType, fileBody, options = {}) {
    const cleanPath = String(filePath || '').trim();
    if (!SAFE_STORAGE_PATH_RE.test(cleanPath) || cleanPath.includes('..')) {
      return { ok: false, errorCode: 'UNSAFE_PATH', message: formatUploadError('UNSAFE_PATH') };
    }
    const cleanMime = String(contentType || '').trim().toLowerCase();
    const mimeInfo = ALLOWED_IMAGE_MIMES[cleanMime];
    if (!mimeInfo || cleanMime === 'image/jpg') {
      return { ok: false, errorCode: 'UNSUPPORTED_TYPE', message: formatUploadError('UNSUPPORTED_TYPE') };
    }
    const ext = cleanPath.split('.').pop().toLowerCase();
    if (!mimeInfo.allowedExts.includes(ext)) {
      return { ok: false, errorCode: 'MAGIC_MISMATCH', message: formatUploadError('MAGIC_MISMATCH') };
    }
    const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : MAX_UPLOAD_BYTES;
    const bodySize = fileBody && (typeof fileBody.size === 'number' ? fileBody.size : fileBody.byteLength);
    if (typeof bodySize === 'number') {
      if (bodySize <= 0) {
        return { ok: false, errorCode: 'EMPTY_FILE', message: formatUploadError('EMPTY_FILE') };
      }
      if (bodySize > maxBytes) {
        return { ok: false, errorCode: 'FILE_TOO_LARGE', message: formatUploadError('FILE_TOO_LARGE') };
      }
    }
    return { ok: true, filePath: cleanPath, contentType: mimeInfo.canonicalMime };
  }

  const api = {
    MAX_UPLOAD_BYTES,
    ALLOWED_EXTS,
    ALLOWED_IMAGE_MIMES,
    SAFE_STORAGE_PATH_RE,
    detectRasterImageFromBytes,
    parseAndValidateFileName,
    buildSafeStorageFilename,
    validateImageFile,
    validateStorageUploadRequest,
    formatUploadError,
  };

  if (root && typeof root === 'object') {
    root.RoohUploadSecurity = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
