(() => {
  const DATABASE_NAME = "lumen-pwa";
  const DATABASE_VERSION = 1;
  let databaseTask;

  function openDatabase() {
    if (!("indexedDB" in window)) {
      return Promise.reject(new Error("Este navegador no admite IndexedDB."));
    }
    if (databaseTask) return databaseTask;

    databaseTask = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains("snapshots")) {
          database.createObjectStore("snapshots", { keyPath: "accountId" });
        }
        if (!database.objectStoreNames.contains("outbox")) {
          const outbox = database.createObjectStore("outbox", { keyPath: "id" });
          outbox.createIndex("accountId", "accountId", { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("No se pudo abrir IndexedDB."));
      request.onblocked = () => reject(new Error("IndexedDB está bloqueada por otra pestaña."));
    }).catch(error => {
      databaseTask = null;
      throw error;
    });
    return databaseTask;
  }

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Falló una operación de IndexedDB."));
    });
  }

  function transactionComplete(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(
        transaction.error || new Error("Falló una transacción de IndexedDB.")
      );
      transaction.onabort = () => reject(
        transaction.error || new Error("Se canceló una transacción de IndexedDB.")
      );
    });
  }

  async function getSnapshot(accountId) {
    const database = await openDatabase();
    const transaction = database.transaction("snapshots", "readonly");
    return requestResult(transaction.objectStore("snapshots").get(accountId));
  }

  async function putSnapshot(accountId, data) {
    const database = await openDatabase();
    const transaction = database.transaction("snapshots", "readwrite");
    const completion = transactionComplete(transaction);
    await requestResult(transaction.objectStore("snapshots").put({
      accountId,
      data,
      updatedAt: Date.now()
    }));
    await completion;
  }

  async function enqueue(accountId, operation) {
    const database = await openDatabase();
    const transaction = database.transaction("outbox", "readwrite");
    const completion = transactionComplete(transaction);
    const id = `${accountId}:${operation.path}`;
    await requestResult(transaction.objectStore("outbox").put({
      id,
      accountId,
      method: operation.method,
      path: operation.path,
      body: operation.body,
      updatedAt: Date.now()
    }));
    await completion;
  }

  async function listOutbox(accountId) {
    const database = await openDatabase();
    const transaction = database.transaction("outbox", "readonly");
    return requestResult(
      transaction.objectStore("outbox").index("accountId").getAll(accountId)
    );
  }

  async function removeOutbox(id) {
    const database = await openDatabase();
    const transaction = database.transaction("outbox", "readwrite");
    const completion = transactionComplete(transaction);
    await requestResult(transaction.objectStore("outbox").delete(id));
    await completion;
  }

  async function clearAccount(accountId) {
    const database = await openDatabase();
    const transaction = database.transaction(["snapshots", "outbox"], "readwrite");
    const completion = transactionComplete(transaction);
    transaction.objectStore("snapshots").delete(accountId);
    const outbox = transaction.objectStore("outbox");
    const entries = await requestResult(outbox.index("accountId").getAllKeys(accountId));
    for (const id of entries) outbox.delete(id);
    await completion;
  }

  window.LumenOfflineStore = Object.freeze({
    clearAccount,
    enqueue,
    getSnapshot,
    listOutbox,
    putSnapshot,
    removeOutbox
  });
})();
