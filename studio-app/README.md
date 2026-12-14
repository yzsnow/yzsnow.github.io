# Twilight Studio（独立桌面版）

基于 **Tauri v2 + Rust + 系统 WebView2** 构建的轻量 Windows 独立博客管理与一键推送应用。

## 核心功能

- **文章写作台**：文章列表搜索、新建/编辑/删除、导入 `.md`、Ctrl+S 保存、Ctrl+V 粘贴截图自动上传、封面图上传、Markdown 实时预览（原生支持 `/assets/...` 本地图片预览）。
- **站点配置**：可视化编辑 `twilight.config.yaml`（站点标题/副标题、主题色相、壁纸模式、作者信息、公告、Giscus 评论）以及 `src/content/about.md`。
- **构建与一键推送**：查看当前 Git 分支、待提交变更与最近提交记录；支持本地 `pnpm build` 校验、一键 `git add / commit / push` 触发 GitHub Pages 自动部署。
- **桌面端增强**：
  - 自动识别博客仓库目录，支持通过系统文件夹选择器切换不同 Twilight 仓库；
  - 一键启动/停止本地 Astro 预览服务（`pnpm dev`），关闭应用时自动清理后台进程。

## 直接运行

编译后的独立可执行文件位于：

```text
studio-app/src-tauri/target/release/twilight-studio.exe
```

可直接双击运行，或右键发送到桌面快捷方式使用。

## 重新编译

```powershell
cargo build --release --manifest-path studio-app/src-tauri/Cargo.toml
```
