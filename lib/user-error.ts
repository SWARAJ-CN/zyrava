/** Only messages written by the app may be shown to listeners. */
export class UserFacingError extends Error {}

export function userMessage(error: unknown, fallback: string) {
  return error instanceof UserFacingError ? error.message : fallback;
}
