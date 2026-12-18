<p align="center"><img src="icons/icon-128.png" width="82" alt=""></p>
<h1 align="center">Translate DS</h1>
<p align="center"><strong>A browser extension that displays a translation below each original paragraph.</strong></p>
<p align="center"><a href="https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-chrome.zip">Chrome ZIP</a>　·　<a href="https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-safari.zip">Safari trial ZIP</a>　·　<a href="README.md">中文</a></p>

Translate DS extracts text from a webpage and checks the local cache. It sends uncached paragraphs to DeepSeek or a compatible provider in batches, removing duplicates within each batch. Translations appear as plain text below the original paragraphs. Links and formatting remain in the original text.

**You supply your own API key.** Automatic translation is off by default. Your provider may charge for requests.

![An English article with Chinese translations below each paragraph](docs/bilingual.png)

<sub>Actual Chrome extension showing an original sample article with translations supplied through the offline cache.</sub>

## Translation options

- **Translate a page.** Press Alt+A (⌥A on Mac) to show or remove translations. Headers, navigation and footers are skipped by default. Retry individual paragraphs if a request fails.
- **Check a passage.** Select the text and choose 临时翻译 in the context menu.
- **Translate a sentence you wrote.** Paste it into the toolbar popup. Press Ctrl+Enter or ⌘+Enter to translate between Chinese and English.

Page translation supports Simplified and Traditional Chinese, English, Japanese and Korean. It operates on the top-level document. It skips code, standard input fields and paragraphs longer than 6,000 characters. Embedded frames and PDF viewers are outside its scope.

## Install

**Chrome 116 or newer**　Extract the [Chrome ZIP](https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-chrome.zip). Open `chrome://extensions`, enable developer mode, choose **Load unpacked** and select the directory with `manifest.json`.

**Safari on macOS**　Download the [Safari ZIP](https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-safari.zip). In Safari → Settings → Advanced, enable features for web developers. In the Developer tab, choose **Add Temporary Extension…** and select the ZIP or extracted folder. Safari removes [temporary extensions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension) after 24 hours or when you quit, whichever comes first.

For an Xcode project, run the command below in the source directory with Python 3.9 or later and a full Xcode installation. Replace the example identifier, choose a signing team in Xcode, build the app and enable its extension in Safari.

```sh
python3 scripts/safari.py ../translate-ds-safari --bundle-id org.example.TranslateDS
open ../translate-ds-safari/project/TranslateDS/TranslateDS.xcodeproj
```

## Your provider and your data

Use the settings button in the toolbar popup. Check the endpoint and model before entering your own API key. The default endpoint is `https://api.deepseek.com`. Compatible providers need Chat Completions and JSON output. Both translation and connection tests can cost money.

Automatic translation is off by default. When enabled, it can send text from the current page and subsequently opened authorized sites to your provider. Page requests may include newly loaded text and up to 200 characters of the page title. Avoid using it for confidential material.

The extension stores the key, source text and cached translations in local browser storage without additional encryption. Clear the cache in advanced settings. To remove the key, clear its field and save. Translation requests go directly to the selected provider.

## License

Translate DS 0.5.0 is a personal project with no scheduled maintenance. It is unaffiliated with DeepSeek or other translation extensions. Original code uses the [MIT license](LICENSE). Character detection includes mappings derived from OpenCC under [Apache 2.0](LICENSES/OpenCC.txt). See [third-party notices](THIRD_PARTY_NOTICES.md).

[SI Journal Rank](https://github.com/ALPSIYH/journal-rank) for journal rankings · [Paper Reader](https://github.com/ALPSIYH/paper-reader) for research projects, literature reviews and bilingual reading
