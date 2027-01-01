# Releasing the Mac and Windows apps

Nothing is released yet: `desktop/source.json` is empty, so no app looks for a newer version, and there's no key. Until then the workflow below ends after it has shown what it made.

## A new version

1. In a pull request, raise the number in `desktop/package.json` and write in `desktop/news.md` what's new, in plain words. Another agent reads it, and the five checks are green, as with every change.
2. Start the workflow "Release the apps" on main. *Build* makes the three packages that the app fetches, and what a person takes first: `Stock-Desk-Mac.dmg` for both kinds of Mac, and `Stock-Desk-Windows.exe`, which installs without admin rights. It opens each on a computer of its own kind, and tries a whole update there with packages and keys made for that moment. If one trial fails, nothing goes out, and no input changes that.
3. *Show* writes on the page of the run what the version is: commit, what's new, sizes and checksums. If something that signs, builds or takes a version has changed since the last one, it stops there and names the files. A second agent reads them, says so in a review on GitHub, and the workflow is started again with that commit in `read`. The first version always needs it. Whoever starts it can fill in `read`, so it's a guard against carelessness and no lock.
4. *Release* signs the three short descriptions, puts the packages out as `app-v0.2.0`, and last gives the release `apps-1` the new descriptions. That's the one the apps read. If it's cut off on the way, "Re-run failed jobs" goes on from there with the same packages.

Nothing is merged that touches `.github/workflows` while a version goes out: GitHub then refuses to put a release on the older commit, with 403 or 404, and running it again doesn't help. A new start does.

**No agent puts a key into the environment `app-release` or changes it.** With the key at GitHub, whoever can put code into main can bring it onto every computer that has the app. The second reader and the checks are what stands before that.

## What an app trusts

Only the description, a short text with the system, generation, version, size and checksum, and only with a signature by one of two keys. It's checked before anything of it is read or downloaded, and the package after it. Whoever can only write to the releases can keep a version from the apps, but can't give them one of their own.

The app never goes to a lower number. The newest version is the "latest" release, so its downloads always have the same address. Every other release (`data`, `owners`, `apps-1`) is a pre-release, which GitHub never makes the latest by itself.

## The keys

The owner makes both with `node scripts/app-keys.ts ~/spare-key.txt` on their own computer. The first goes straight into the environment at GitHub and is never shown. The spare goes into the file, and from there into a password manager.

The first key signs versions of the present *generation*. The spare signs only the first version of the next one, which goes before every number of this one. So if somebody else got hold of the first key, nothing they sign can keep the apps from a new pair.

If the first key is lost, or known to others:

1. If it got out, the way it did is closed first. Otherwise the new one goes the same way.
2. The owner puts the old spare from the password manager into a file again and runs `node scripts/app-keys.ts ~/new-spare-key.txt ~/spare-key.txt`. It makes sure that this is the spare the apps know, replaces the key at GitHub and prints the new `desktop/source.json`, with the old spare's public half as `rescuedBy`.
3. The owner gives GitHub the old spare for one version: `gh secret set APP_SPARE --env app-release < ~/spare-key.txt`.
4. That version is released as usual. It goes to the place where the apps of the old generation look, and stays there for good, so that one that was closed for months finds it too.
5. Once that version has proved itself, the owner removes `APP_SPARE`, and the next pull request takes out `rescuedBy`. From then on the new first key signs. Until then the old spare is needed: if the rescue itself is bad, a mended one with a higher number has to be signed by it once more.

## A bad version

`node scripts/app-publish.ts back 0.3.0 0.2.0` gives the apps the signed descriptions of 0.2.0 again and hides the packages of 0.3.0. Without an older one, as for the first version of all and the first after a rescue, it's `back 0.3.0`: the apps then find nothing, which they read as "no newer one". It needs no key, only the right to write to the repository. Nobody new gets 0.3.0 then. Who has it keeps it until a version with a higher number comes, so a mended 0.3.1 should follow soon. An app whose new version doesn't start goes back by itself.
