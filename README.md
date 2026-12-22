# Hide Chat Bar for Gemini

An unofficial Chrome extension for [gemini.google.com](https://gemini.google.com) that hides the chat input bar until you hover, click, or start typing. It is not made by Google and is not affiliated with Google.

## Development

Load `hide-chat-bar/` in Chrome using `chrome://extensions` → **Developer mode** → **Load unpacked**.

## Tests

The test drives the extension in Chromium against a mock Gemini page using [Playwright](https://playwright.dev):

```bash
npm install -g playwright && npx playwright install chromium
NODE_PATH="$(npm root -g)" node hide-chat-bar/test/bar.test.js
```

## Logo and icons

`hide-chat-bar/icons/logo-updated.png` is the source logo. Generate the toolbar icons and Chrome Web Store icon from it with:

```bash
pip install Pillow
python3 scripts/generate_icons.py
```

## Packaging for the Chrome Web Store

```bash
scripts/package.sh
```

This writes `dist/hide-chat-bar-<version>.zip` with only the files Chrome needs.

## License

[MIT](LICENSE)
