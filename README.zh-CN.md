# Linker

**文档语言：** [English](README.md) | [Русский](README.ru.md) | [Español](README.es.md) | [简体中文](README.zh-CN.md)

Linker 是适用于桌面版 [Obsidian](https://obsidian.md/) 的社区插件。它让 Markdown 笔记保持为普通 Wiki 链接，同时根据规则自动嵌入受支持的附件；还可以将单独的 YouTube 视频网址转换为嵌入式播放器。

**版本：** 0.6.0 · **状态：** 已收录于 Obsidian 社区插件目录 · **要求：** Windows、macOS、Linux 桌面版 Obsidian 1.8.7 或更新版本。

## 功能

- Markdown 笔记保持 `[[笔记.md]]`，图片、PDF、音频和视频等附件按规则转换为 `![[文件.ext]]`。
- 自动处理新输入、粘贴或使用 `[[` 自动补全创建的 Wiki 链接。
- 将单独的 YouTube 视频网址（包括 Shorts 和 `/live/`）转换为 `![](URL)`。
- 批量转换当前笔记或整个库中的已有链接前，会先预览并要求确认。
- 界面支持自动（跟随 Obsidian）、English、Русский、Español 和简体中文。
- 可选的新建 Markdown 笔记处理，包括导入工具的初始写入；侧边栏按钮打开当前笔记转换预览。
- 可选的粘贴 URL 标题获取、单独获取与刷新命令，以及当前笔记预览中的标题获取。
- 无需账号或额外服务。网页标题网络请求详见下文。

- **外部文件与文件夹：** 创建 Markdown `file:///` 或 Wiki `[[external:...]]` 链接，无需将文件复制进笔记库。

> **从 Linker4Obsidian 0.4.0 或更早版本迁移：**插件 ID 从 `linker4obsidian` 改为 `linker`。禁用旧插件，把 Linker 0.5.0 或更高版本安装在 `.obsidian/plugins/linker/`；如需保留设置，可复制原来的 `data.json`。确认新版本正常运行后再删除旧文件夹。

**文件系统访问与隐私：**外部链接功能仅供桌面端使用。用户选择或点击外部文件或文件夹链接时，插件通过 Node.js 检查指定本地路径的元数据，并通过 Electron 请求操作系统打开或显示该对象。访问笔记库外路径仅用于此功能。插件不会读取或上传外部文件内容，也不会收集遥测数据。获取网页标题是下文所述的独立可选网络功能。

## 安装（Windows、macOS 和 Linux）

> 批量转换链接或测试开发版本之前，请先备份笔记库。

### 在 Obsidian 中安装（推荐）

1. 打开 **设置 → 第三方插件（Community plugins）→ 浏览（Browse）**。
2. 搜索 **Linker**（作者：**bratietokone**），或访问 [Linker 插件页面](https://obsidian.md/plugins?id=linker)。
3. 点击 **安装**，然后 **启用**。在 **设置 → Linker** 中选择界面语言和链接规则。

此方式适用于 Windows、macOS、Linux，并可通过社区插件机制接收正式更新。**正常安装不需要手动下载文件。**

### 手动安装（高级用法与本地测试）

要测试指定 GitHub 版本或开发分支构建：

1. 从 [GitHub Releases](https://github.com/bratietokone/Linker4Obsidian/releases) 或对应分支的 CI 构建产物获取 `main.js`、`manifest.json` 和 `styles.css`。**0.6.0 仅提供三个独立文件，不提供 ZIP 安装包**；部分旧版本提供 ZIP。
2. 找到 **Obsidian 笔记库目录**（不是应用安装目录），在其中创建 `.obsidian/plugins/linker/`。
3. 将两个文件放入对应目录：

   ```text
   YourVault/
   └── .obsidian/
       └── plugins/
           └── linker/
               ├── main.js
               ├── manifest.json
               └── styles.css
   ```

4. 重启 Obsidian 或重新加载社区插件，并启用 **Linker**。

使用开发构建替换稳定版之前，请先备份笔记库和 `data.json`。正式发布需要通过本地测试。

### 显示隐藏文件夹

| 系统 | 示例路径 | 显示隐藏文件 |
| --- | --- | --- |
| Windows | `C:\\Users\\<用户名>\\Documents\\MyVault\\.obsidian\\plugins\\linker\\` | 文件资源管理器：查看 → 显示 → 隐藏的项目。 |
| macOS | `/Users/<用户名>/Documents/MyVault/.obsidian/plugins/linker/` | Finder：**Cmd+Shift+.** |
| Linux | `/home/<用户名>/Documents/MyVault/.obsidian/plugins/linker/` | 文件管理器：**Ctrl+H**。 |

以上仅为示例，笔记库可以放在任何位置。请勿多创建一层 `linker/linker/`。

## 界面语言

在 **设置 → Linker → 界面语言** 中选择 **自动**、**English**、**Русский**、**Español** 或 **简体中文**。自动模式会跟随受支持的 Obsidian 界面语言，其他语言使用英语作为默认回退。

切换后设置、通知及对话框立即更新，命令面板中的名称需要重新加载插件才能更新。

## 默认链接规则

| 内容 | 结果 |
| --- | --- |
| Markdown 笔记（`.md`、`.markdown`） | `[[Notes/我的笔记.md]]` |
| 图片（`.png`、`.jpg`、`.webp` 等） | `![[图片.webp]]` |
| PDF 文件 | `![[文档.pdf]]` |
| 本地视频 | `![[视频.mp4]]` |
| 本地音频 | `![[音频.mp3]]` |
| 其他扩展名 | `[[压缩包.zip]]` |
| 独立的 YouTube 视频 URL | `![](https://www.youtube.com/watch?v=VIDEO_ID)` |
| 其他网站 URL | 保持普通链接 |

可以自定义文件类型和扩展名。**始终保留链接** 的优先级高于 **始终嵌入**。附件能否预览取决于 Obsidian 是否支持该格式。

## 外部文件与文件夹

在 **设置 → Linker → 外部文件与文件夹** 中，有独立的设置页面。可以启用外部链接，并选择新链接使用 Markdown 或 Wiki 格式；两种格式均可打开。

```markdown
[项目](<file:///home/user/Projects/>)
[报告](<file:///home/user/Documents/report.pdf>)

[[external:/home/user/Projects/|项目]]
[[external:/home/user/Documents/report.pdf|报告]]
```

通过命令面板中的 **插入外部文件链接** 或 **插入外部文件夹链接** 选择文件或文件夹。可以使用系统文件选择器（如可用），也可以手动输入绝对路径，并修改链接名称。

在阅读模式或 Live Preview 中点击链接，会使用默认应用或文件管理器打开；也可以在设置中选择仅显示目标所在位置。可执行文件不会由该功能直接运行。无效或不存在的路径会显示提示。暂不支持远程文件主机或其他 URI 协议。

**注意：** 不会复制或嵌入外部文件，也不会修改现有附件规则。

## 使用方法

- **新链接：** 输入 `[[...]]` 或通过自动补全选择文件。
- **拖拽和粘贴附件：** Obsidian 负责附件管理，插件则在生成 Wiki 链接后应用相应规则。
- **YouTube：** 在合适的单独一行粘贴视频网址即可嵌入播放器。
- **已有笔记：** 使用命令面板（`Ctrl+P` / `Cmd+P`），先预览，再转换当前笔记或整个库中的链接。

侧边栏按钮与当前笔记转换命令使用相同的预览流程。可选的新笔记处理将本地转换规则应用于新建 Markdown 文件及导入工具的初始写入；已有笔记和后续更新需手动处理。此流程不会获取网页标题。

插件不会撤销用户主动创建的嵌入内容，会跳过代码块、行内代码、YAML 前置元数据及包含 HTML 注释的行。**批量转换前请备份笔记库。**

**YouTube 设置：**主开关 **启用 YouTube 嵌入** 控制是否允许转换，包括通过 `Ctrl+P` / `Cmd+P` 调用的预览转换命令。下级选项 **粘贴和输入时自动嵌入** 仅控制编辑器内的即时转换。关闭此项后，新粘贴或输入的 YouTube 链接不会自动变化，但仍可手动运行转换命令。关闭主开关则两种方式均被禁用。已有设置会保留。

## 网页标题

在 **设置 → Linker → 网页标题** 中可独立配置以下选项：

- **粘贴时自动获取标题**（默认关闭）：将粘贴的普通 HTTP(S) URL（包括正文中的多个 URL）转换为带标题的 Markdown 链接。手动输入不会发起请求。将单个 URL 粘贴到选中的单行文本上时，使用该文本作为标题。
- **转换当前笔记时获取标题**（默认关闭）：使用现有功能区按钮或当前笔记命令，选择转换类别、准备预览，再确认修改。保留已有标题；符合条件的 YouTube 嵌入优先。
- **在编辑器右键菜单显示标题操作**（默认开启）：获取普通 URL 的标题，或刷新已有 Markdown 链接的标题。命令面板中的对应命令不受自动模式开关限制。

**网络与隐私：** 获取标题时通过 Obsidian 向目标 URL 发送 GET 请求（包含路径和查询参数，不包含片段），不使用第三方标题服务。不希望访问相应站点时，请勿请求敏感或带签名的 URL。无遥测数据收集或持久缓存；成功获取的标题在内存中缓存最多 30 分钟。失败时保留原始链接。启动、全库转换、自动导入和同步不会获取标题。排除 IP 字面量及明显的本地主机名，但 DNS 和重定向由 Obsidian 处理，无法保证私有网络隔离。原生 API 无法取消已提交的请求或预先限制下载大小；插件仅解析不超过 2 MiB 的响应，每个服务实例最多三个并发请求，每个已开始的请求最多等待十秒。[技术细节](docs/WEB_LINK_TITLES.md)。

## 限制

- 验收测试在 Fedora 桌面版 Obsidian 上完成；0.6.0 尚未在 Windows、macOS 和最低支持版本上单独复测。

- 外部路径必须为绝对路径，因设备而异；Flatpak 等沙箱环境可能限制访问。
- 仅支持 **桌面版 Obsidian**。
- 不会嵌入只有播放列表的链接或其他网站的内容。
- 不会将 `[文件](图片.png)` 这样的普通 Markdown 文件链接转换为 Wiki 嵌入。
- 已有链接需要通过命令转换；其他插件可能影响编辑器的链接插入行为。

## 开发

需要 Node.js 和 npm。TypeScript 源码位于 `src/`，本地化文件位于 `src/locales/`，使用 esbuild 在构建时生成 `main.js`；该文件不提交至 Git，而是由 GitHub Actions 自动附加到 Release。

```bash
npm ci
npm run validate
npm run typecheck
npm run lint
npm run build
npm test
```

GitHub Actions 会执行相同的检查。

## 开发与发布审批流程

**当前稳定版本为 0.6.0。** 规划中的功能不代表已经发布。

1. **每个开发阶段开始前均需详细讨论**范围、风险、验收标准及回归测试方案。
2. 在**独立 Git 分支和 Pull Request** 中开发。执行 `npm ci`、`npm run validate`、`npm run typecheck`、`npm run lint`、`npm run build`、`npm test`。CI 还会检查构建是否可重现，并提供测试安装产物。
3. 维护者**在自己的电脑上使用桌面版 Obsidian 进行本地测试**，必要时从源码自行构建，并检查链接、附件、YouTube 和设置的回归情况。发现问题先修复后复测。
4. **只有获得明确的发布批准后**，才将 `manifest.json` 和 `package.json` 更新为商定的 `X.Y.Z` 版本，并同步更新各语言 CHANGELOG。将新版号提交到 `main` 会自动触发发布，因此批准前不得修改版本号。
5. [Publish Linker release 工作流](https://github.com/bratietokone/Linker4Obsidian/actions/workflows/release.yml) 会执行校验、构建、测试、构建证明并发布 GitHub Release `X.Y.Z`（不加 `v`），附带 `main.js`、`manifest.json` 与 `styles.css`。生成文件不提交 Git；已经发布的版本不会被覆盖。

**CI 成功不等于允许发布。** 测试分支不得直接发布；每个新阶段开始前都需重新讨论。

## 后续设想（0.6.0 尚未实现）

Linker 将继续专注于链接的创建、转换、格式化、分析和维护。

- **Link Cleaner：** 谨慎移除已知的跟踪参数并规范化 URL。
- **Link Formatting：** 按域名配置链接标题与展示格式的规则。
- **Attachment Audit：** 以只读方式发现缺失的附件和未检测到引用的文件，提供依据、排除规则及报告。选择性移至回收站的功能须单独设计和测试。
- **External Link Maintenance：** 按需检查外部本地文件和文件夹的可用性，并预览移动后链接的修复方案。
- **兼容性与代码质量：** 继续处理 [Obsidian Community 审查意见（Issue #9）](https://github.com/bratietokone/Linker4Obsidian/issues/9)，不削弱安全保护，也不擅自更改兼容性要求。

详见[开发路线图](docs/ROADMAP.md)。以上为未来发展方向，**并非已实现的功能、确定的实现顺序或发布时间表**。

## 相关链接

- [版本发布](https://github.com/bratietokone/Linker4Obsidian/releases)
- [更新日志](CHANGELOG.zh-CN.md)
- [项目仓库](https://github.com/bratietokone/Linker4Obsidian)
- [问题反馈与建议](https://github.com/bratietokone/Linker4Obsidian/issues)
- [许可证](LICENSE)

本项目是独立社区项目，与 Obsidian 官方无关联。
