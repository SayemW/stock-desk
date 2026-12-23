// What a request to another server ended with.

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Refused by this server itself, for `seconds`: it says nothing about the one that would have been asked. */
export class Limited extends HttpError {
  seconds: number;
  constructor(status: number, seconds: number) {
    super(status, status === 429 ? "That was a lot at once. Please wait a moment." : "Busy just now. Please try again in a moment.");
    this.seconds = seconds;
  }
}
