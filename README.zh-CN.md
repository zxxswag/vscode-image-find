# Image Find · 图片文字查找

[English](README.md) · **简体中文** · [下载 v0.1.1 安装包](https://github.com/zxxswag/vscode-image-find/releases/download/v0.1.1/image-find-0.1.1.vsix)

在 VS Code 里打开图片，按 **Ctrl+F**（macOS 按 **⌘F**）就能搜索图片中的文字。插件在本地识别简体中文和英文，直接在图上高亮匹配的字符，支持在结果之间上下跳转。

![在 VS Code 中搜索 DATA，共 4 处匹配。当前第 2 处为橙色，另外 3 处为黄色。](docs/preview.png)

## 安装和使用

1. 下载 [image-find-0.1.1.vsix](https://github.com/zxxswag/vscode-image-find/releases/download/v0.1.1/image-find-0.1.1.vsix)。在 **VS Code 1.90 或更高版本的桌面版**中，打开 **扩展 → … → 从 VSIX 安装…**，选择刚下载的文件。从旧版升级后，请运行 **开发人员: 重新加载窗口**，再重新打开图片。
2. 打开 PNG、JPG、JPEG、BMP 或静态 WebP 图片。如果进入了内置预览，右键图片标签页，选择 **重新打开编辑器的方式… → Image Find · 图片文字查找**。如需记住该文件类型的打开方式，可选择 **配置默认编辑器**。
3. 按 **Ctrl+F** 或点击放大镜。首次识别期间就可以输入关键词。按 **Enter** 跳到下一处，**Shift+Enter** 回到上一处，**Esc** 退出查找并恢复原来的视图。

也可以在下载目录中运行 `code --install-extension image-find-0.1.1.vsix` 安装。

### 用样例试搜

下载[样例图片](https://raw.githubusercontent.com/zxxswag/vscode-image-find/v0.1.1/tests/fixtures/sample.png)，用 Image Find 打开。开始时关闭查找框里的三个选项，再按表格逐项试用。

| 搜索内容 | 开启的选项 | 预期结果 |
| --- | --- | --- |
| `DATA` | 无 | 4 处，当前项为橙色，其余为黄色 |
| `USB_DATA` | 无 | 2 处，只高亮前缀，后面的 `_01` 和 `_02` 保持原样 |
| `_` | 无 | 6 个下划线 |
| `DATA_\d+` | 正则表达式（`.*`） | 匹配 `DATA_01` 和 `DATA_02` |
| `DATA` | 仅全词匹配（`ab`） | 使用 VS Code 默认分隔符时为 0 处 |
| `图片文字` | 无 | 中文行里有 1 处匹配 |

普通查找默认忽略大小写，也能找到单词中的一部分。**全词匹配**遵循 VS Code 的 `editor.wordSeparators` 设置。默认情况下，下划线属于标识符，所以 `USB_DATA_01` 里的 `DATA` 不是独立单词。要精确找到某个完整标识符，可以开启全词匹配，再输入 `USB_DATA_01`。

## 快捷键和图片操作

| 操作 | 快捷键或按钮 |
| --- | --- |
| 打开查找框并选中已有关键词 | Ctrl+F 或 ⌘F |
| 下一处 / 上一处，首尾循环 | Enter / Shift+Enter、F3 / Shift+F3 或向下 / 向上按钮 |
| 在单行输入时切换结果 | ↓ / ↑ |
| 切换区分大小写、全词匹配、正则表达式 | `Aa`、`ab`、`.*` 或 Alt+C、Alt+W、Alt+R |
| 在查找框插入换行 | Ctrl+Enter 或 ⌘Enter，也可直接粘贴多行文字 |
| 清除高亮并恢复查找前的位置和缩放比例 | Esc |
| 以指针为中心缩放 / 平移 | 滚轮 / 拖动 |
| 在原始尺寸和适应窗口之间切换 | 双击图片 |

匹配文字太小时，插件会自动放大并定位。手动调整倍率后，切换结果时会保持该倍率。插件的状态信息和按钮提示使用中文。

## 离线识别与限制

- **本地处理。** 安装包已包含 Tesseract.js、WebAssembly 和中英文模型。首次查找才启动识别，后续查找复用内存中的索引。文件更新后会重新加载，关闭图片即可释放索引。插件不会上传图片、搜索词或识别文字，也不会修改原图。
- **代码截图。** 插件在送入 OCR 的图片副本上增强细下划线，对大图分块识别，相邻区域有重叠。优先按字符位置高亮，缺少字符坐标时使用词框。
- **识别精度。** 小字、旋转文字、低对比度、复杂背景和 `0` 与 `O` 等相似字符可能导致漏识别或误读。多行查找遵循识别出的阅读顺序。如果下划线被误读成空格，可以开启正则并试搜 `USB[ _]DATA`。
- **查找范围。** 仅搜索当前静态图片。查找在独立线程中执行，支持 JavaScript 正则表达式，超时 1.5 秒后停止。最多显示前 20,000 个结果，计数后的 `+` 表示还有更多匹配项。

## 构建与测试

使用 Node.js 22 或更高版本和 npm，在项目根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm test
npm run package
```

`npm test` 执行类型检查、构建和自动化测试，其中包括对样例图片的真实离线识别。`npm run package` 在项目根目录生成 VSIX。安装构建依赖时需要访问 npm。

运行桌面集成测试时，先运行 `npm run build`，将环境变量 `VSCODE_EXECUTABLE_PATH` 指向 VS Code 桌面版可执行文件，再运行 `npm run test:editor`。测试使用独立的用户配置和工作区。本版桌面集成测试在 Windows 上完成。

| 目录 | 内容 |
| --- | --- |
| [src](src) | 自定义编辑器、OCR、文字索引、查找线程和图片预览 |
| [scripts](scripts) | 构建脚本和离线加载逻辑 |
| [tests](tests) | 查找及识别测试、VS Code 集成测试和样例图片 |
| [docs](docs) | 插件预览截图和版本说明 |

插件代码暂未指定许可证。随包组件的许可说明见[第三方声明](THIRD_PARTY_NOTICES.md)和安装包中的 `dist/licenses.txt`。
