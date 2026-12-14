# Releasing an update

Coldbrew is listed on the Chrome Web Store (covers Chrome, Brave, Edge) and Firefox Add-ons (covers Firefox, LibreWolf). Installed copies update on their own once a new version is approved.

1. Bump `version` in `manifest.json` and `package.json` (for example 2.0.0 to 2.0.1). Stores reject a version number they have already seen.
2. Run `npm test`.
3. Build the zip from the repo root:
   ```
   rm -f dist/*.zip && zip -qr dist/coldbrew.zip manifest.json app.html app.css content.js linkedin-watch.js background.js src icons fonts LICENSE PRIVACY.md
   ```
4. Chrome: developer dashboard › Coldbrew › Package › Upload new package › Submit for review.
5. Firefox: addons.mozilla.org/developers › Coldbrew › Upload New Version › same zip. Answer No to the source-code question (no build step).
6. If permissions changed, update the justifications on Chrome's Privacy tab, and update `PRIVACY.md` and `docs/privacy.html` if what leaves the browser changed.

Never change `browser_specific_settings.gecko.id` (`coldbrew@blemons445`). Firefox treats a new ID as a different add-on.
