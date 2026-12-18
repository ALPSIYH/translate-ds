<p align="center"><img src="icons/icon-128.png" width="82" alt=""></p>
<h1 align="center">Translate DS</h1>
<p align="center"><strong>逐段翻译网页并在原文下方显示译文的浏览器扩展。</strong></p>
<p align="center"><a href="https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-chrome.zip">下载 Chrome 版</a>　·　<a href="https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-safari.zip">下载 Safari 试用包</a>　·　<a href="README.en.md">English</a></p>

扩展提取网页正文，先查本地缓存，再把需要翻译的段落分批发送给 DeepSeek 或你选择的兼容服务。同一批里重复的段落只提交一次。译文以纯文本插在对应段落下方，原文中的链接和格式保留。

**使用时需自备 API 密钥。** 自动翻译默认关闭，发给服务商的请求可能产生费用。

![网页里的英文标题、两段原文和紧随其后的中文译文，右下角可一键还原](docs/bilingual.png)

<sub>Chrome 扩展实拍。文章和译文为原创演示内容，使用离线缓存展示排版。</sub>

## 翻译方式

| 操作 | 用法 |
| --- | --- |
| 整页双语 | 点「翻译此页」，或按 Alt+A，Mac 上为 ⌥A。再次触发可还原。 |
| 翻译选段 | 选中文字，右键选择「临时翻译」。 |
| 临时输入 | 在弹窗粘贴文字，按 ⌘+Enter 或 Ctrl+Enter。以中文为主时译成英文，其他情况译成中文。 |
| 调整译文 | 设置中选择简体中文、繁體中文、英语、日语或韩语，调整颜色和字号。 |
| 局部失败 | 点「重试」补翻失败的段落。 |

页面翻译处理顶层网页。代码块、普通输入框、部分隐藏元素及超过 6,000 字符的长段落会被跳过。默认跳过网站导航、页头和页脚。内嵌框架、浏览器内部页面和 PDF 阅读器不在支持范围。模型可能误译或漏译，重要内容请核对原文。

## 安装

**Chrome 116 及以上**　[下载 ZIP](https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-chrome.zip) 并解压。在 `chrome://extensions` 打开开发者模式，点「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。

**Mac 上的 Safari**　[下载 Safari ZIP](https://github.com/ALPSIYH/translate-ds/releases/download/v0.5.0/translate-ds-0.5.0-safari.zip)。在 Safari 的「设置 → 高级」开启网页开发者功能，再到「设置 → 开发者 → 添加临时扩展」，按系统提示选择下载的 ZIP。如果浏览器已经解压，选包含 `manifest.json` 的文件夹即可。

[Apple 的临时扩展](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension)会在退出 Safari 或满 24 小时后移除，以先发生者为准。包内没有签名的安装程序。要自行签名运行，可按下方说明构建 macOS 应用。

**第一次翻译**　点工具栏的书本图标，进入设置，核对服务地址和模型，再填入密钥。建议先选一小段公开文字试译。「测试连接」也会向服务商发出实际请求，可能计费。

默认使用 `https://api.deepseek.com` 和 `deepseek-flash`。更换服务前请确认其兼容 Chat Completions 和 JSON 输出。Chrome 和 Safari 分开保存设置。

## 权限、隐私和费用

- 扩展在获得浏览器访问权限的 HTTP 和 HTTPS 页面加载内容脚本，用于识别段落、响应快捷键和插入译文。首次启用时自动翻译关闭。建议只对需要翻译的网站授权。
- 启动整页翻译后，未命中缓存的正文、后续动态加载的文字以及网页标题的前 200 个字符可能发送到所选服务。在弹窗开启「自动」会立即尝试翻译当前页，后续打开的获授权网页也会触发这个流程。请勿在邮箱、内部系统和含个人资料的页面启用自动翻译。
- 划词与临时翻译把选中或手动输入的文字提交给服务。请求带有你的 API 密钥，由扩展直接发给所选服务，不经过项目服务器。服务商可能记录请求、按量计费。长页面、重试和自动翻译都可能增加用量。
- 浏览器扩展的本地存储保存设置、密钥及原文和译文缓存，未另行加密。可以在「设置 → 高级」清除缓存。要清除密钥，请留空并保存。清除缓存不会撤回已经发出的请求。

<details>
<summary><strong>从源码构建 macOS Safari 应用</strong></summary>

需要完整的 Xcode、Safari 扩展转换工具和 Python 3.9 或以上版本。在源码根目录运行下列命令。输出目录必须位于源码目录外，且不能已存在。请将示例 Bundle ID 换成自己的标识符。

```sh
python3 scripts/safari.py ../translate-ds-safari --bundle-id org.example.TranslateDS --build
```

脚本在新目录中准备扩展资源，生成 Xcode 工程并编译未签名的 Release 构建。省略 `--build` 可仅生成工程。脚本不会安装应用或更改 Safari 设置。

使用 Xcode 打开 `../translate-ds-safari/project/TranslateDS/TranslateDS.xcodeproj`，为应用和扩展目标设置自己的开发团队与签名，构建并运行应用。然后在 Safari 设置的「扩展」中启用 TranslateDS，选择可访问的网站，并在扩展设置中另行配置密钥。Safari 版保留网页内的 ⌥A 快捷键。

</details>

<details>
<summary><strong>运行离线测试</strong></summary>

在提供内置 `fetch` 和 `navigator` 的 Node.js 22 或更新版本中运行 API、配置和后台消息测试。测试使用模拟响应，无需配置密钥。

```sh
npm --offline test
```

另有五组网页用例，覆盖分段、整页翻译、自动模式、弹窗和设置。以下命令需要本地 Python Playwright 和 Chrome。若使用 Playwright 配套安装的 Chromium，可省略 `--chrome`。脚本将测试页面请求映射到本地文件并阻止外部请求。

```sh
python3 scripts/browser_tests.py --chrome
```

这些测试不验证第三方服务的实际可用性、翻译质量或浏览器商店审核结果。

</details>

## 项目与许可

Translate DS 0.5.0 是个人项目，与 DeepSeek 和其他翻译扩展没有隶属关系。版本随自用需求更新，没有固定维护计划。

项目自有代码采用 [MIT 许可](LICENSE)。简繁字形判断使用从 OpenCC 单字映射整理的两个字符列表，保留 [Apache 2.0 许可](LICENSES/OpenCC.txt)，来源和改动见[第三方说明](THIRD_PARTY_NOTICES.md)。

---

**同系列**　[SI Journal Rank](https://github.com/ALPSIYH/journal-rank) 根据本地数据标注期刊分区　·　[Paper Reader](https://github.com/ALPSIYH/paper-reader) 整理文献、建立研究计划、翻译和阅读论文
