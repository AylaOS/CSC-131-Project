/* 
   Temporarily stores collection photos between
   camera.html and survey.html using IndexedDB.
*/

const PhotoStorage = (() => {

  const DB_NAME = "WasteCollectionDB";
  const STORE_NAME = "photos";
  const PHOTO_KEY = "pendingPhotos";

  // Open the database
  function openDB() {
    return new Promise((resolve, reject) => {

      const request = indexedDB.open(DB_NAME, 1);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };

      request.onsuccess = () => resolve(request.result);

      request.onerror = () => reject(request.error);

    });
  }

  // Save photos
  async function savePhotos(photos) {

    const db = await openDB();

    return new Promise((resolve, reject) => {

      const transaction = db.transaction(STORE_NAME, "readwrite");

      transaction.objectStore(STORE_NAME).put(
        Array.from(photos),
        PHOTO_KEY
      );

      transaction.oncomplete = () => {
        db.close();
        resolve();
      };

      transaction.onerror = () => {
        db.close();
        reject(transaction.error);
      };

    });

  }

  // Retrieve saved photos
  async function getPhotos() {

    const db = await openDB();

    return new Promise((resolve, reject) => {

      const transaction = db.transaction(STORE_NAME, "readonly");

      const request = transaction
        .objectStore(STORE_NAME)
        .get(PHOTO_KEY);

      request.onsuccess = () => {
        resolve(request.result || []);
      };

      request.onerror = () => {
        reject(request.error);
      };

      transaction.oncomplete = () => db.close();

    });

  }

  // Delete saved photos
  async function clearPhotos() {

    const db = await openDB();

    return new Promise((resolve, reject) => {

      const transaction = db.transaction(STORE_NAME, "readwrite");

      transaction.objectStore(STORE_NAME).delete(PHOTO_KEY);

      transaction.oncomplete = () => {
        db.close();
        resolve();
      };

      transaction.onerror = () => {
        db.close();
        reject(transaction.error);
      };

    });

  }

  return {
    savePhotos,
    getPhotos,
    clearPhotos
  };

})();