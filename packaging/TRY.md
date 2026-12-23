# Trying Stock Desk

Use the Desktop trial run for the reviewed commit on `misty/desktop-build`. Under Artifacts choose **Stock-Desk-macos-latest-arm64** for Apple silicon, **Stock-Desk-macos-latest-x64** for an Intel Mac or **Stock-Desk-windows-latest-x64** for 64-bit Intel or AMD Windows. Extract the downloaded ZIP, then extract the Stock-Desk ZIP inside it. Its SHA-256 is printed in the build step. Keep the previous build in a separate folder.

- **Mac** — Move Stock Desk.app to a folder you control and open it. This test build has an ad-hoc signature and no Apple notarization. If macOS flags an unidentified developer, verify the source and build first. See [Apple's guidance for apps outside the App Store](https://support.apple.com/en-us/102445). If the app is reported damaged or harmful, stop.
- **Windows** — Keep the extracted folder together and open Stock Desk.exe. The application has no publisher certificate. If Windows warns about the publisher, check the build and file first. If blocked, close the dialog and report its wording. Leave security settings enabled.

The app uses the local profile, without an account or SEC contact. It gets published figures, ratings and fund ownership from the project and fetches prices from Yahoo on this computer. The first price download can take a while. Open a stock first, then check lists and screens. Reopen a screen to include newly downloaded stocks. Try copying selected symbols, making a screen, then quitting and reopening. Please report the OS, which build, the step and what happened. Leave personal details out.

These are test builds. No automatic replacement of the app is enabled. Quit before switching builds. The program and your data live separately. Keep the previous program and back up your profile before trying a different version.
