# Desktop comparison

Each completed launch saves a checkpoint. Check that the JSON has three launches and a final memory sample before treating it as complete.

Use **Desktop trial → Run workflow → misty/desktop-trial** once the registration file is on main. Check the branch tip before dispatch. Running on main only prints guidance. Nothing here belongs on the releases page. The trial branch is separate from the registration PR.

Each of four jobs builds on a standard macOS or Windows runner and uploads one ZIP before starting the test server. It removes the local ZIP, downloads the artifact, checks the ad-hoc Mac signature, and runs the extracted programs. The archive contains executables, the built desk page, the bundled fixture generator and launch scripts. Fixtures are made in temporary storage only. The only other upload is a JSON measurement file. No artifacts include a user profile, database, runtime logs or saved prices.

To try the downloaded build manually, extract it and use Start.command or Start.cmd. Record what the OS allows and any warnings. The automated check starts the programs directly after an Actions artifact download. It cannot demonstrate browser quarantine, Gatekeeper approval, SmartScreen or Smart App Control. The Mac bundle is ad-hoc signed, with no Developer ID or notarization. Windows has no project signature. Upstream runtime signatures may remain.

## Reading the measurements

- Both use the existing home server, real web build and the same 51 synthetic stocks. Neither requires a separate desktop page. No production feed, account or remote storage is exercised.
- Three launches per job. Launch-to-chart begins when spawning the bundled Node server and includes generating fixtures. Shell-to-chart starts when spawning the desktop window against the ready local server. Both end at a loopback signal after the first chart frame. Neither includes a human click or OS warning time.
- Each launch waits four seconds then steps through 50 stocks with ArrowDown, targeting 200 ms between starts. A slow step can delay the next. A step ends after a frame with a changed symbol, chart, years and RS rating. Missing after one second counts as a miss. Compare misses, median and p95 first. A null percentile means a miss at that rank. Runs on shared machines can vary.
- On launch three, the test samples summed process-tree RSS after ten minutes, including idle time. The Node server is counted separately. Shared pages can be counted twice. System-managed WebKit helpers outside the tree can be missed, so Mac totals are lower-confidence.
- Archive size includes Node and the shared page for both. Tauri uses the OS webview and assumes WebView2 is installed on Windows. Electron ships Chromium and also has its own Node runtime. Both still use the same independent Node process for this trial.
- Trial page updates use a per-run Ed25519 key in memory. A corrupted payload must leave the original page intact. A valid payload must atomically replace it and run the timing probe in each window. This tests page updates outside the signed bundle. Production still needs an embedded trust root, a version policy, distribution, recovery and separate native updates.
- Electron shell files total 11 lines including package metadata. Tauri totals 41 including Cargo, build configuration and the empty bootstrap HTML. Shared trial infrastructure and generated files are excluded. Electron needs Chromium updates. Tauri needs the Rust toolchain and compatibility testing on two webviews. Prefer less shell-specific work if measured stepping and reliability are close.
