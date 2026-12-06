export class ServiceError extends Error {
  constructor(message: string, override readonly cause?: unknown) {
    super(message);
    this.name = "ServiceError";
  }
}

/** Unwrap a database response, turning errors into a readable ServiceError. */
export function unwrap<T>(
  res: { data: T; error: { message: string } | null },
  action: string,
): NonNullable<T> {
  if (res.error) throw new ServiceError(`Could not ${action}: ${res.error.message}`, res.error);
  if (res.data === null || res.data === undefined) throw new ServiceError(`Could not ${action}: no data returned`);
  return res.data as NonNullable<T>;
}
