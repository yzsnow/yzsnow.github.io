---
title: "欢迎来到 yzsnow 的博客"
published: 2026-12-14
description: "博客正式基于 Astro + Twilight 搭建并托管于 GitHub Pages，记录本站的功能特性与后续写作计划。"
tags: ["博客", "Astro", "GitHub Pages"]
category: "随笔"
pinned: true
draft: false
---

## 博客上线了

经过一番定制与美化，个人博客正式搭建完成并托管在 GitHub Pages！

### 本站已完善的功能与美化

- **深色暮光玻璃质感**：支持深浅主题一键切换，卡片带有细腻的边缘高光与悬浮动效。
- **顶部阅读进度条**：阅读长文时实时反馈当前进度，兼容无刷新路由切换。
- **丰富的 Markdown 能力**：支持代码行号与折叠、KaTeX 数学公式、Mermaid 流程图、提示块（Callouts）以及图片灯箱预览。
- **全站本地搜索**：构建时自动生成 Pagefind 索引，纯静态托管也能秒级检索。
- **Giscus 评论系统**：基于 GitHub Discussions，免维护独立后端，且自动跟随站点深浅模式切换主题。
- **自动部署**：通过 GitHub Actions 在推送 `main` 分支后自动构建并发布到 `yzsnow.github.io`。

### 常用写作命令

```bash
# 本地预览
pnpm dev

# 创建新文章
pnpm new-post

# 本地构建（含 Pagefind 搜索索引）
pnpm build
```

> [!TIP]
> 后续所有新文章都放在 `src/content/posts/` 目录下，提交并推送到 `main` 分支即可自动更新线上站点。
