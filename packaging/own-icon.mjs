// The finished package has to carry our icon. Packager says nothing where an icon is missing, and Electron's stays.
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";

/** Without its ending: packager takes .icns for a Mac and .ico for Windows. */
export const ICON = "packaging/icon/icon";

/** The Mac shows the file its Info.plist names. */
export function checkMac(app) {
  const about = readFileSync(join(app, "Contents/Info.plist"), "utf8");
  const named = /<key>CFBundleIconFile<\/key>\s*<string>([^<]+)<\/string>/.exec(about)?.[1];
  assert.ok(named, "The Mac package names no icon");
  assert.doesNotMatch(about, /CFBundleIconName/, "Another icon goes before ours");
  assert.ok(readFileSync(join(app, "Contents/Resources", named)).equals(readFileSync(ICON + ".icns")), "Not our icon on the Mac");
}

/** Windows shows the picture inside the .exe, in Explorer, on the taskbar and in the window. */
export function checkWindows(exe) {
  const { entries } = NtExecutableResource.from(NtExecutable.from(readFileSync(exe)));
  const groups = Resource.IconGroupEntry.fromEntries(entries);
  const ours = Data.IconFile.from(readFileSync(ICON + ".ico")).icons;
  assert.equal(groups.length, 1, "More than one icon in the .exe");
  const inside = groups[0].getIconItemsFromEntries(entries);
  assert.equal(inside.length, ours.length, "Not our sizes in the .exe");
  const bytes = item => Buffer.from(item.bin ?? item.generate());
  for (const [i, icon] of ours.entries()) assert.ok(bytes(inside[i]).equals(bytes(icon.data)), "Not our icon in the .exe");
}
