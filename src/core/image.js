/* 图片压缩：长边 ≤1600，质量自 0.92 起降，最多 12 次，仍超标则缩尺寸 */

const MAX_EDGE = 1600;
const QUALITY_START = 0.92;
const MAX_TRIES = 12;
const MIN_QUALITY = 0.35;

export class ImageError extends Error {}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(jpeg|png|webp|gif|bmp)$/.test(file.type)) {
      reject(new ImageError('图片格式不支持'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new ImageError('读取图片失败')); };
    img.src = url;
  });
}

function draw(img, w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageError('当前浏览器不支持图片处理');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toBlob(canvas, quality) {
  return new Promise((resolve) => {
    if (canvas.toBlob) canvas.toBlob((b) => resolve(b), 'image/jpeg', quality);
    else resolve(null);
  });
}

/**
 * @param {File} file
 * @param {number} targetKB 目标体积（10–100）
 * @returns {Promise<{blob:Blob,dataUrl:string,size:number}>}
 */
export async function compressImage(file, targetKB = 100) {
  const target = Math.max(10, Math.min(100, Number(targetKB) || 100)) * 1024;

  let img;
  try {
    img = await loadImage(file);
  } catch (e) {
    throw e instanceof ImageError ? e : new ImageError('读取图片失败');
  }

  const ratio = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  let w = img.naturalWidth * ratio;
  let h = img.naturalHeight * ratio;

  let canvas = draw(img, w, h);
  let quality = QUALITY_START;
  let blob = await toBlob(canvas, quality);
  let tries = 1;

  while (blob && blob.size > target && tries < MAX_TRIES) {
    if (quality > MIN_QUALITY) {
      quality = Math.max(MIN_QUALITY, quality - 0.07);
    } else {
      // 质量已到底：缩尺寸再试
      w *= 0.85;
      h *= 0.85;
      canvas = draw(img, w, h);
      quality = QUALITY_START;
    }
    blob = await toBlob(canvas, quality);
    tries += 1;
  }

  if (!blob) throw new ImageError('图片格式不支持');

  // 兜底：仍超标则继续等比缩小（最多再 6 次）
  let guard = 0;
  while (blob.size > target && guard < 6) {
    w *= 0.8;
    h *= 0.8;
    canvas = draw(img, w, h);
    blob = await toBlob(canvas, Math.max(MIN_QUALITY, quality));
    guard += 1;
  }

  const dataUrl = canvas.toDataURL('image/jpeg', Math.max(MIN_QUALITY, quality));
  return { blob, dataUrl, size: blob.size };
}

/* ---------- IndexedDB 图片缓存：跨刷新有效 ---------- */
const DB_NAME = 'qn-images';
const STORE = 'blobs';
let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('no-idb')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function idbGet(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (e) { return null; }
}

export async function idbSet(key, val) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) { /* 缓存失败不影响渲染 */ }
}

/* 图片优先读本地缓存，未命中回源并写回；失败不阻塞 */
export async function cachedImageUrl(url) {
  if (!url) return '';
  const hit = await idbGet(url);
  if (hit) {
    try { return URL.createObjectURL(hit); } catch (e) { /* fallthrough */ }
  }
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return url;
    const blob = await res.blob();
    await idbSet(url, blob);
    return URL.createObjectURL(blob);
  } catch (e) {
    return url;
  }
}
