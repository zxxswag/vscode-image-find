# Image Find · 图片文字查找

**English** · [简体中文](README.zh-CN.md) · [Download v0.1.1 for VS Code](https://github.com/zxxswag/vscode-image-find/releases/download/v0.1.1/image-find-0.1.1.vsix)

Press **Ctrl+F** (**⌘F** on macOS) to find text in an image in VS Code. Search English and Simplified Chinese offline, see each match on the image and jump between results.

![Four matches for DATA in VS Code. Only the matching letters are highlighted, with the second result in orange.](docs/preview.png)

## Install and try it

1. Download [image-find-0.1.1.vsix](https://github.com/zxxswag/vscode-image-find/releases/download/v0.1.1/image-find-0.1.1.vsix). In **VS Code desktop 1.90 or later**, open **Extensions → … → Install from VSIX…** and select the file. If upgrading, run **Developer: Reload Window** and reopen the image.
2. Open a PNG, JPEG, BMP or static WebP file. If VS Code shows the built-in preview, right-click the tab and select **Reopen Editor With… → Image Find · 图片文字查找**. Use **Configure Default Editor** to remember your choice for that file type.
3. Press **Ctrl+F** or click the magnifying glass. You can type while the first scan runs. **Enter** goes to the next match, **Shift+Enter** goes back and **Esc** restores your original view.

You can also install from the download directory with `code --install-extension image-find-0.1.1.vsix`.

### Try these searches

Save the [sample image](https://raw.githubusercontent.com/zxxswag/vscode-image-find/v0.1.1/tests/fixtures/sample.png) and open it in Image Find. Start with all three search options off.

| Search | Option | Expected result |
| --- | --- | --- |
| `DATA` | Plain text | 4 matches. The active one is orange and the others are yellow. |
| `USB_DATA` | Plain text | 2 prefixes. The suffixes `_01` and `_02` stay outside the highlight. |
| `_` | Plain text | 6 underscores |
| `DATA_\d+` | Regular expression (`.*`) | `DATA_01` and `DATA_02` |
| `DATA` | Whole word (`ab`) only | 0 matches with the default VS Code word separators |
| `图片文字` | Plain text | 1 match inside the Chinese line |

By default, search ignores case and matches parts of words. **Whole word** uses `editor.wordSeparators`. An underscore normally belongs to the identifier, so `DATA` in `USB_DATA_01` is part of a larger word. To find one complete identifier, enable **Whole word** and search for `USB_DATA_01`.

## Controls

| Action | Shortcut or control |
| --- | --- |
| Open Find and select the previous query | Ctrl+F or ⌘F |
| Next / previous match, wrapping at either end | Enter / Shift+Enter, F3 / Shift+F3, or the down / up buttons |
| Navigate in a single-line query | ↓ / ↑ |
| Toggle case, whole word, regular expression | `Aa`, `ab`, `.*` or Alt+C, Alt+W, Alt+R |
| Insert a line break | Ctrl+Enter or ⌘Enter, or paste multiple lines |
| Clear highlights and restore the original position and zoom | Esc |
| Zoom around the pointer / pan | Mouse wheel / drag |
| Switch between actual size and fit | Double-click the image |

Image Find zooms in when a match is small. If you adjust the zoom yourself, it keeps that setting as you navigate. The extension's status messages and tooltips are in Chinese.

## Recognition and privacy

- **Local processing.** The VSIX includes Tesseract.js, WebAssembly and both language models. Image Find starts OCR on the first search and reuses the in-memory index until the file changes or the tab closes. It never uploads your image, search terms or recognized text. The original file stays unchanged.
- **Code screenshots.** The OCR pass strengthens thin underscores on a copy of the image and splits large images into overlapping tiles. Highlights use character positions where available and fall back to word boxes.
- **Accuracy.** Small or rotated text, low contrast, complex backgrounds and similar characters such as `0` and `O` can cause errors. Multiline searches follow the recognized reading order. When OCR reads an underscore as a space, try `USB[ _]DATA` in regex mode.
- **Scope.** Search covers the current static image. The search worker uses JavaScript regular expressions, stops after 1.5 seconds and shows up to 20,000 matches. A trailing `+` indicates more results.

## Build and test

With Node.js 22 or newer and npm, run these commands in the repository root.

```sh
npm ci --ignore-scripts
npm test
npm run package
```

`npm test` checks TypeScript, builds the extension and runs tests including offline OCR on the sample image. `npm run package` creates the VSIX in the project root. Installing dependencies requires access to npm.

For the desktop integration test, run `npm run build`, set `VSCODE_EXECUTABLE_PATH` to the VS Code desktop executable and run `npm run test:editor`. The test launches a separate profile and workspace. The desktop test for this release ran on Windows.

| Directory | Contents |
| --- | --- |
| [src](src) | Custom editor, OCR, text indexing, search worker and image preview |
| [scripts](scripts) | Build steps and offline loader |
| [tests](tests) | Search and OCR tests, VS Code integration test and sample image |
| [docs](docs) | Preview screenshot and release notes |

No license has been specified for the extension code. See [third-party notices](THIRD_PARTY_NOTICES.md) and `dist/licenses.txt` in the VSIX for bundled components.
