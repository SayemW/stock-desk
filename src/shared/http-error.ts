// What a request to another server ended with.

export class HttpError extends Error {
  status: number;
  /** So many ms the other server asks to wait, where it says so. */
  wait: number;
  constructor(status: number, message: string, wait = 0) {
    super(message);
    this.status = status;
    this.wait = wait;
  }
}

/** `Retry-After` in ms, which is in seconds or a date; 0 where there is none. */
export function retryAfter(headers: Headers, now = Date.now()): number {
  const said = headers.get("retry-after") ?? "", wait = /^\d+$/.test(said) ? Number(said) * 1000 : Date.parse(said) - now;
  return wait > 0 ? wait : 0;
}

/** Refused by this server itself, for `seconds`: it says nothing about the one that would have been asked. */
export class Limited extends HttpError {
  seconds: number;
  constructor(status: number, seconds: number) {
    super(status, status === 429 ? "That was a lot at once. Please wait a moment." : "Busy just now. Please try again in a moment.");
    this.seconds = seconds;
  }
}
