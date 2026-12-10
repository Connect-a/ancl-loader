type Failure = { ok: false; message: string };

export type OkOrFailure = { ok: true } | Failure;

export type OkWithOrFailure<TValue extends object> = ({ ok: true } & TValue) | Failure;

export const toErrorMessage = (e: unknown): string => {
  if (e instanceof Error) return e.message;
  return String(e);
};

export const isNotFoundError = (e: unknown): boolean => e instanceof DOMException && e.name === 'NotFoundError';

export const isAbortError = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';

export const ignoreAbortError = (e: unknown): void => {
  if (!isAbortError(e)) throw e;
};
