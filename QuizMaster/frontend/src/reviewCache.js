const DB_NAME = 'quizmaster-review-cache';
const DB_VERSION = 1;
const STORE_NAME = 'attemptReviews';

function openReviewDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB không khả dụng trên trình duyệt này.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error || new Error('Không mở được IndexedDB.'));
    request.onblocked = () => reject(new Error('IndexedDB đang bị chặn bởi một tab khác.'));
  });
}

function cacheKey(userId, attemptId) {
  return `${String(userId)}:${String(attemptId)}`;
}

export async function writeReviewCache(userId, attemptId, review) {
  const database = await openReviewDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put({
        key: cacheKey(userId, attemptId),
        userId: String(userId),
        attemptId: String(attemptId),
        savedAt: new Date().toISOString(),
        review
      });
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error('Không lưu được bản xem lại.'));
      transaction.onabort = () => reject(transaction.error || new Error('Giao dịch IndexedDB đã bị hủy.'));
    });
  } finally {
    database.close();
  }
}

export async function readReviewCache(userId, attemptId) {
  const database = await openReviewDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(cacheKey(userId, attemptId));
      request.onsuccess = () => resolve(request.result?.review || null);
      request.onerror = () => reject(request.error || new Error('Không đọc được bản xem lại.'));
    });
  } finally {
    database.close();
  }
}
