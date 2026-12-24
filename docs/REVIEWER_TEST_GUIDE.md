# Test guide for reviewers

Tweako changes how a page looks in the user's own browser. It has no account, no payment and no server of ours. Nothing is hidden or behaves differently for reviewers.

## Without any key

1. Install, open an ordinary website such as https://en.wikipedia.org/wiki/Main_Page and click the Tweako icon. A popup opens. Press "Panel position" at its top and choose "Right side", because Chrome closes a popup at the first click on the page. (chrome:// pages and the Web Store cannot be edited.)
2. Press Start editing, then click a heading on the page.
3. In Design, Style, change Font size and press Enter. The heading changes. Use Undo and Redo at the top.
4. Add: insert a button or a section. Layers: see the page's structure.
5. Devices: pick a phone size. Chrome shows its "started debugging this browser" bar, because this uses the `debugger` permission. Press Back to full width or close the panel: the bar goes away.
6. History, Create report: a tab opens with pictures from before and after.
7. Export: see and copy the code.
8. Reload the page. Every edit is gone. The website itself was never changed.

## With AI

AI needs a key of your own. An OpenRouter account has free models: https://openrouter.ai/keys. If the publisher gave you a key, it is in the Test instructions tab of the dashboard, never in the package.

9. Settings, AI provider: choose OpenRouter, paste the key, press Connect, allow access when Chrome asks. Filter by Free and pick a model.
10. In AI, type "make this heading calmer" and press Generate. A dialog names what is sent and to whom. No, thanks sends nothing. I agree sends the request; look at the preview, then Apply or Reject.
11. Settings, Privacy: "See what AI would get" shows the exact data. "Take back permission" makes the dialog appear again. "Disconnect and delete key" removes the key and the site access.

A wrong key shows an error and is not saved.
