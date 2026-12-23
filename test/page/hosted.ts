import type { Page } from "../../scripts/browser.ts";

/** A synthetic account and the local files under a hosted night name. */
export async function hosted(page: Page, site: string) {
  const NIGHT = "2026-12-22-2230";
  await page.tab.route("**/auth/me", (route) => route.fulfill({ json: { signIn: true, id: 7, name: "Ann" } }));
  await page.tab.route("**/api/own**", (route) => route.fulfill({ status: 503, json: { error: "Not here" } }));
  // The files of this computer, given out under a name as they have it at the host.
  await page.tab.route("**/n/**", async (route) => {
    const { pathname } = new URL(route.request().url()), own = (await (await fetch(`${site}n/current`)).text()).trim();
    if (pathname === "/n/current") return route.fulfill({ body: NIGHT });
    return route.fulfill({ response: await route.fetch({ url: site.slice(0, -1) + pathname.replace(NIGHT, own) }) });
  });
  // The desk's own server knows nobody, and has one set of lists.
  await page.tab.route("**/api/watch**", (route) => {
    const headers = route.request().headers();
    delete headers["x-person"];
    return route.continue({ headers });
  });
  await page.tab.addInitScript(() => { if (window === top && location.pathname === "/") localStorage.setItem("own-person", "7"); });
}
