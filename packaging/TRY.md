# Try Stock Desk on your computer

This is a test build. It has no verified publisher certificate. Only open it if you trust the project and the download came from the linked Stock Desk run. If a warning says the app is harmful or damaged, the file name is unexpected, or your computer blocks it without offering a choice, stop and tell us what you saw. Leave your security settings on.

## Get the right download

1. Sign in to GitHub and open [the Stock Desk build](https://github.com/SayemW/stock-desk/actions/runs/51397871144). Scroll down to **Artifacts**. This build is from 23 December 2026, and its items stay until 28 December. After that, ask for a fresh build.
2. Click the item for your computer. On a Mac, the Apple menu → **About This Mac** shows the chip or processor.

   | Computer | Download |
   | --- | --- |
   | Mac with Apple silicon (M1, M2 or later) | Stock-Desk-mac-arm64 |
   | Mac with Intel processor | Stock-Desk-mac-x64 |
   | Windows with 64-bit Intel or AMD processor | Stock-Desk-windows-x64 |

3. There are two ZIP files, one inside the other. If your browser already unpacked one, start with the next file. Keep any previous build in a separate folder.

## Mac

1. Open **Downloads** in Finder. Double-click the downloaded ZIP. Open the resulting folder if there is one, then double-click the ZIP inside.
2. Move **Stock Desk** to **Applications** and double-click it. If the desk appears, you're done.
3. If macOS says it cannot verify the developer, dismiss the message. Open the Apple menu → **System Settings** → **Privacy & Security**.
4. Scroll down to **Security**. Check that the message names Stock Desk. Click **Open Anyway**, confirm **Open** if asked, and authenticate if macOS asks.

These prompts follow [Apple’s guidance](https://support.apple.com/en-us/102445). The automated build machine does not show us the prompts you see after downloading in a browser.

## Windows

1. Open **Downloads** in File Explorer. Right-click the ZIP → **Extract All** → **Extract**. Repeat for the ZIP inside.
2. Keep the extracted folder together. Double-click **Stock Desk.exe**. If extensions are hidden, look for **Stock Desk** with type **Application**.
3. If **Windows protected your PC** appears, select **More info**. Check that the app is **Stock Desk.exe**. The publisher may be unknown. If you trust this build, choose **Run anyway**. If the button is missing, stop.

This is the expected SmartScreen sequence, not a dialog we observed on the runner. [Microsoft’s guidance](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) describes the warning and when opening may be blocked.

## On first use

Stock Desk opens without a Stock Desk account. Your computer fetches prices from Yahoo and downloads the project's published figures, ratings and fund ownership. Open a stock while prices load. The first download took between 40 and 80 minutes on our test machine. The top bar says how far it is, and you can close the app: it carries on where it stopped. The screens and prices of an earlier test build should stay when you replace the app. We tried that on Linux, where the list, the page setting and the stored prices we checked all stayed; not yet on a Mac or Windows. Reopen a screen to include newly downloaded stocks.

Try copying selected symbols and making a screen. Quit, reopen and check that your screen is still there. If something fails, tell us your operating system, the step and the wording of any warning. Leave personal details out. This build does not update itself.
