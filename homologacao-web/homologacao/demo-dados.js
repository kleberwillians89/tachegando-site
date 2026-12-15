(() => {
    let database;

    function open() {
        if (database) return database;
        database = new Promise((resolve, reject) => {
            const request = indexedDB.open("tachegando-homologacao", 1);
            request.onupgradeneeded = () => request.result.createObjectStore("dados");
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        return database;
    }

    async function read(key, initial) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const request = db.transaction("dados").objectStore("dados").get(key);
            request.onsuccess = () => resolve(request.result ?? initial);
            request.onerror = () => reject(request.error);
        });
    }

    async function update(key, initial, mutate) {
        const db = await open();
        return new Promise((resolve, reject) => {
            const transaction = db.transaction("dados", "readwrite");
            const store = transaction.objectStore("dados");
            const request = store.get(key);
            let result;
            let failure;
            request.onsuccess = () => {
                try {
                    const value = request.result ?? initial;
                    result = mutate(value);
                    store.put(value, key);
                } catch (error) {
                    failure = error;
                    transaction.abort();
                }
            };
            transaction.oncomplete = () => resolve(result);
            transaction.onabort = () => reject(failure ?? transaction.error);
        });
    }

    window.tachegandoDemoData = { read, update };
})();
