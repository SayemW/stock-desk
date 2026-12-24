# Releasing the Mac and Windows apps

Nothing is released yet: `desktop/source.json` is empty, so no app looks for a newer version, and there's no key. Until then the workflow below ends after it has shown what it made.

## A new version

1. In a pull request, raise the number in `desktop/package.json` and write in `desktop/news.md` what's new, in plain words. Another agent reads it, and the five checks are green, as with every change.
2. Start the workflow "Release the apps" on main. *Build* makes the three packages, opens each on a computer of its own kind, and tries a whole update there with packages and keys made for that moment. If one trial fails, nothing goes out, and no input changes that.
3. *Show* writes on the page of the run what the version is: commit, what's new, sizes and checksums. If something that signs, builds or takes a version has changed since the last one, it stops there and names the files. A second agent reads them, and the workflow is started again with that commit in `read`. The first version always needs it.
4. *Release* signs the three short descriptions, puts the packages out as `app-v0.2.0`, and last gives the release `apps-1` the new descriptions. That's the one the apps read.

**No agent puts a key into the environment `app-release` or changes it.** With the key at GitHub, whoever can put code into main can bring it onto every computer that has the app. The second reader and the checks are what stands before that.

## What an app trusts

Only the description, a short text with the system, generation, version, size and checksum, and only with a signature by one of two keys. It's checked before anything of it is read or downloaded, and the package after it. Whoever can only write to the releases can keep a version from the apps, but can't give them one of their own.

The app never goes to a lower number. The apps' releases are pre-releases and never the "latest" one: that's the day's data, where the site and the apps read it.

## The keys

The owner makes both with `node scripts/app-keys.ts spare-key.txt` on their own computer. The first goes straight into the environment at GitHub and is never shown. The spare goes into the file, and from there into a password manager.

The first key signs versions of the present *generation*. The spare signs only the first version of the next one, which goes before every number of this one. So if somebody else got hold of the first key, nothing they sign can keep the apps from a new pair.

If the first key is lost, or known to others:

1. The owner runs `node scripts/app-keys.ts new-spare-key.txt again`. It replaces the key at GitHub and prints the new `desktop/source.json`, with the old spare's public half as `rescuedBy`.
2. The owner gives GitHub the old spare for one version: `gh secret set APP_SPARE --env app-release < spare-key.txt`.
3. That version is released as usual. It goes to the place where the apps of the old generation look, and stays there for good, so that one that was closed for months finds it too.
4. The owner removes `APP_SPARE`, and the next pull request takes out `rescuedBy`. From then on the new first key signs.

## A bad version

`node scripts/app-publish.ts back 0.3.0 0.2.0 FOLDER` gives the apps the signed descriptions of 0.2.0 again and hides the packages of 0.3.0. It needs no key, only the right to write to the repository. Nobody new gets 0.3.0 then. Who has it keeps it until a version with a higher number comes, so a mended 0.3.1 should follow soon. An app whose new version doesn't start goes back by itself.
