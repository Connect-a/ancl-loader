export const createConcurrencyLimit = (limit: number) => {
  let active = 0;
  const waiters = new Array<() => void>();

  const acquire = (signal?: AbortSignal): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      if (active < limit) {
        active++;
        return resolve();
      }
      const grant = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = () => {
        waiters.splice(waiters.indexOf(grant), 1);
        reject(signal!.reason);
      };
      waiters.push(grant);
      signal?.addEventListener('abort', onAbort, { once: true });
    });

  const release = (): void => {
    const next = waiters.shift();
    if (next) next();
    else active--;
  };

  const run = async <T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    await acquire(signal);
    try {
      return await task();
    } finally {
      release();
    }
  };

  return { run };
};

export const warnOnRejection = (message: string, promise: Promise<unknown>): void => {
  promise.catch((e: unknown) => console.warn(message, e));
};

export const createTimeoutSignal = (timeoutMs: number, signal?: AbortSignal): AbortSignal => {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  return AbortSignal.any([signal, timeoutSignal]);
};

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
