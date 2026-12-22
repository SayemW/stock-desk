// The part of signing in that talks with Google: OpenID Connect with a code, by openid-client.
import * as openid from "openid-client";
import type { Online } from "./online.ts";

export const MESSAGES = {
  cancelled: "Signing in was cancelled.",
  notInvited: "This account isn't invited.",
  failed: "Signing in didn't work. Please try again.",
};
export type Message = keyof typeof MESSAGES;

/** What a sign-in under way has to match when it comes back. */
export interface UnderWay {
  state: string;
  nonce: string;
  verifier: string;
}

export interface Google {
  /** Google's page to send someone to. */
  begin(): Promise<{ at: string; way: UnderWay }>;
  /** Who came back from it with what `url` says, or why nobody did. */
  whoCame(url: URL, way: UnderWay): Promise<{ google: string; name: string } | Message>;
}

export function makeGoogle(online: Online): Google {
  // From the settings, never from what a request calls this server.
  const back = `${online.address}/auth/back`;
  const options = online.issuer.startsWith("http:") ? { execute: [openid.allowInsecureRequests] } : undefined;
  let kept: openid.Configuration | undefined;
  /**
   * Google's addresses and keys, asked for once; after a failure, again the next time. Kept once they're
   * there and not while they're asked for: at the host no call can wait for another one's answer.
   */
  const google = async () => (kept ??= await openid
    .discovery(new URL(online.issuer), online.id, undefined, openid.ClientSecretPost(online.secret), options));

  return {
    async begin() {
      const way = { state: openid.randomState(), nonce: openid.randomNonce(), verifier: openid.randomPKCECodeVerifier() };
      const at = openid.buildAuthorizationUrl(await google(), {
        redirect_uri: back,
        // The address is asked for only where it's compared with a list.
        scope: online.who === "invited" ? "openid email profile" : "openid profile",
        state: way.state,
        nonce: way.nonce,
        code_challenge: await openid.calculatePKCECodeChallenge(way.verifier),
        code_challenge_method: "S256",
        prompt: "select_account",
      });
      return { at: at.href, way };
    },
    async whoCame(url, way) {
      if (url.searchParams.get("error") === "access_denied") return "cancelled";
      const tokens = await openid.authorizationCodeGrant(await google(), new URL(url.search, back), {
        expectedState: way.state,
        expectedNonce: way.nonce,
        pkceCodeVerifier: way.verifier,
        idTokenExpected: true,
      });
      const { sub, name, email, email_verified: verified } = tokens.claims()!;
      const invited = verified === true && typeof email === "string" && online.invited.has(email.trim().toLowerCase());
      if (online.who === "invited" && !invited) return "notInvited";
      return { google: sub, name: typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : "Signed in" };
    },
  };
}
