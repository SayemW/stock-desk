/** Why signing in ended without anyone being signed in. */
export const MESSAGES = {
  cancelled: "Signing in was cancelled.",
  notInvited: "This account isn't invited.",
  failed: "Signing in didn't work. Please try again.",
};
export type Message = keyof typeof MESSAGES;
