---
title: "基于安路 FPGA 的智能多媒体应急信息展示终端系统（2026 嵌赛国二）"
published: 2026-12-14
description: "2026 年第九届全国大学生嵌入式芯片与系统设计竞赛 FPGA 安路赛道选题一国二作品：纯 FPGA 实现双路独立 HDMI、任意分辨率 BMP 硬件缩放、1024 点硬件 FFT 频谱与应急报警抢占。"
cover: "/assets/images/posts/anlu-media-player/dual-screen-demo.jpg"
coverInContent: false
category: "项目展示"
tags: ["FPGA", "安路", "Verilog", "嵌入式竞赛", "HDMI"]
sourceLink: "https://github.com/yzsnow/anlu_media_player"
pinned: false
draft: false
---

## 项目简介

本项目是 **2026 年（第九届）全国大学生嵌入式芯片与系统设计竞赛 FPGA 创新设计赛道（安路赛道选题一）** 的参赛作品《**智能多媒体应急信息展示终端系统**》，最终在南京全国总决赛中获得了 **全国二等奖**。

系统基于 **安路 EG4S20BG256（HX4S20C 开发板）** 打造，**完全不依赖外挂 MCU**，在单颗 FPGA 芯片内用纯 RTL 逻辑集成了 FAT32 文件系统解析、任意分辨率 BMP 硬件缩放、SDRAM 6 帧槽预取、双路独立 HDMI 输出、1024 点硬件 FFT 音频频谱、多传感器应急报警抢占以及掉电设置记忆等完整功能。

> [!TIP]
> 项目已完整开源，包含 RTL 源码、Icarus Verilog 自动化仿真套件以及 PC 端素材写卡工具：
> **GitHub 仓库**：[yzsnow/anlu_media_player](https://github.com/yzsnow/anlu_media_player)

---

## 系统实拍与硬件平台

系统支持**主屏信息展示 + 副屏运维终端**双路独立输出：主屏用于高清展示宣传图片、中文滚动字幕、OSD 参数菜单与音频频谱，副屏实时刷新系统运行状态与滚动事件日志，并可通过 4×4 矩阵键盘输入命令反向控制主屏。

![双屏联动展示实拍：左侧为主屏展示界面与底部滚动字幕，右侧为副屏运维监控终端](/assets/images/posts/anlu-media-player/dual-screen-demo.jpg)

硬件核心采用安路 **HX4S20C V1.0** 开发板，板载 SDRAM、SPI Flash、TF 卡槽、双路 HDMI、8 位数码管与蜂鸣器，外部扩展了 **4×4 矩阵键盘** 以及 **火焰 / MQ-2 烟雾传感器** 模块：

![安路 HX4S20C 开发板与传感器、4×4 矩阵键盘硬件接线特写](/assets/images/posts/anlu-media-player/hardware-board.jpg)

---

## 核心特性

### 1. 双路独立 HDMI 输出
- **主屏（HDMI_B）**：输出 `1280×800 @ 59.9 Hz`（16:10），内部以 `640×400` 合成后经 `video_scale2x` 做 `2×2` 无损放大，同时通过 HDMI 通道同步输出 **48 kHz 24-bit PCM 音频**。
- **副屏运维终端（HDMI1）**：独立 PLL 驱动 `1024×600 @ 60 Hz` DVI 字符终端，每 1 ms 同步一次主系统状态，提供 3 个实时状态面板、15 行彩色滚动日志以及矩阵键盘命令行交互。

### 2. 任意分辨率 BMP + 6 帧槽零等待切换
- 支持最多 **16 张** 任意分辨率（`16~4096`）的 24/32-bit 非压缩 BMP 图片，由 `bmp_fit_scaler` 在加载时硬件等比缩放并居中补黑边（0 DSP 消耗）。
- SDRAM 内划分 **6 个帧槽** 围绕当前画面预取，切换时命中即切，并内置 **8 种转场特效**（淡入淡出、横/纵擦除、圆形展开、百叶窗、马赛克、随机溶解、黑场过渡）。
- 支持 TF 卡分类目录（`IMG/`、`MUSIC/`、`SUB/`）与 `PLAY.CFG` 自定义播放列表。

### 3. 实时画质调节、中文 OSD 与 1024 点硬件 FFT
- **四级画质流水**：支持 4 种画面预设及亮度、对比度、色温、伽马调节；所有参数在场消隐期合并生成单张 256 项 RGB 查找表，整帧无撕裂。
- **OSD 叠加**：无操作 5 s 自动隐藏的顶部状态栏 + 底部半透明中文滚动字幕（`SUB.TXT` + `SUB.FNT`）。
- **硬件音频频谱**：纯逻辑实现 **1024 点 Hann 窗定点 FFT**，输出 24 段对数频谱柱、峰值帽与左右声道电平条。

### 4. 应急报警全屏抢占与高可靠性设计
- 布防后可由 **火焰传感器**、**MQ-2 烟雾传感器**（含上电 60 s 预热屏蔽与漏桶滤波）、板载按键或副屏 `alarm` 命令按优先级触发。
- 报警触发后下一帧立即接管全屏，显示触发来源、持续计时与滚动疏散指引，同时通过 HDMI 与板载蜂鸣器同步输出 600–1500 Hz 扫频警笛（逻辑独立生成，不依赖 TF 卡）。
- 支持 `SETTINGS.BIN` 掉电参数记忆、无操作自动息屏休眠、加载器看门狗与 TF 卡热插拔心跳检测。

---

## 工程与验证

为了保证整套纯 FPGA 系统在答辩和长时间运行中的稳定性，仓库中还配套了完整的工程化工具链：

- **自动化 ROM 生成**：通过 Python 脚本统一生成综合用 `EG_LOGIC_BRAM` + `.mif` 与仿真数组，方便快速定制开机画面、菜单、报警提示与终端排版。
- **逐像素仿真回归**：基于 Icarus Verilog + Python 提供 9 项核心模块及压力测试脚本，覆盖缩放、文件夹解析、掉电记忆、热插拔与音频欠载等场景。
- **PC 端写卡工具**：提供 GUI/CLI 素材转换工具，一键将图片、音频与字幕处理为开发板可直接读取的 TF 卡目录结构。

---

## 南京国赛留念

2026 年 11 月，带着这套系统来到南京江北新区参加全国总决赛，正好赶上 FPGA 创新设计竞赛国赛十周年，收获满满，也留下了非常难忘的回忆。

![2026 第九届全国大学生嵌入式芯片与系统设计竞赛全国总决赛现场](/assets/images/posts/anlu-media-player/finals-backdrop.jpg)

![2017–2026 FPGA 创新设计竞赛国赛十周年纪念牌](/assets/images/posts/anlu-media-player/badge-10th.jpg)

![全国总决赛二等奖荣誉证书](/assets/images/posts/anlu-media-player/certificate.jpg)

感谢指导老师白鸿一老师的悉心指导，也感谢队友黄海晗同学一路并肩熬夜调板子、赶仿真。如果对安路 FPGA、纯逻辑 HDMI/SDRAM/FFT 或嵌赛复刻感兴趣，欢迎到 [GitHub 仓库](https://github.com/yzsnow/anlu_media_player) 交流或点个 Star！
