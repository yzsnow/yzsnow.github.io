---
title: Azure虚拟机创建与sing-box部署至魔法猫咪教程
published: 2026-12-17
description: 订阅和使用AI往往需要稳定的纯净IP，本教程会解决这个问题，如有家宽需求文章无法解决。
tags:
- 教程
- 网络
category: 技术
cover: /assets/images/uploads/1797495599135-b09fcbbac892e7da3ef7b8437f6a278a.jpg
pinned: false
draft: false
---

# 写在前面

> 目标：用 Azure for Students 学生订阅创建一台几乎免费的 Ubuntu 虚拟机，在其上通过 `233boy/sing-box` 一键脚本部署 **VLESS-REALITY** 节点，再通过 [VLESS 转 Clash / Mihomo 免费在线转换器](https://shipengtao.com/zh/tools/vless-to-clash/) 转为 YAML 配置文件并导入 Clash 客户端。
>
> 前提：已开通 **Azure for Students** 学生订阅，本文不讲学生认证过程，具体可参考：[学生福利白嫖之路 —— 申请 Azure 学生订阅 - Qzink's Blog](https://blog.qzink.me/posts/学生福利白嫖之路-申请Azure学生订阅/)
>
> **免责与合规声明**：本教程及所涉及的配置方法仅用于**学术交流、技术研究、学习测试**等正当用途。请严格遵守**相关法律法规**及云服务商使用条款，切勿将相关技术用于任何违法违规行为；因不当使用造成的一切后果均由使用者自行承担。

---

## 一、创建 Azure 免费规格虚拟机

### 1. 费用说明与两大避坑点

学生订阅的「免费服务额度」（每月重置）可覆盖计算与系统盘：

| 项目 | 选法 | 实际费用 |
| --- | --- | --- |
| 虚拟机计算 | **Standard B2ats v2**（免费额度 750 小时/月） | ¥0 |
| OS 磁盘 | **64 GiB（P6）Premium SSD** | ¥0 |
| 出站流量 | 免费 15 GB/月（超出按量计费，实测影响很小） | 正常用几乎 ¥0 |
| 公网 IP | Standard 静态 IPv4（不在免费额度内） | 约 ¥0.80/天（约 ¥24/月） |

创建前先记住两个最容易踩的坑：
1. **可用区必须选「区域 3」**：以 `Japan East`（日本东部）为例，免费规格 `B2ats v2` 只在可用区 3 提供，可用区 1、2 选不到，建好后也无法原地跨区更换。
2. **规格与磁盘别选错**：大小必须选 **`B2ats v2`**（不是相近的 `B2ts v2`），系统盘必须选 **`64 GiB（P6）`**（选 30 GiB 的 P4 反而要收费）。

### 2. 创建向导配置（按页签逐步填写）

登录 [Azure 门户](https://portal.azure.com)，顶部搜「虚拟机」→「创建」→「Azure 虚拟机」，按以下四个步骤填写即可（截图中虚拟机名 `yz2-demo` 仅作演示）：

**① 基本信息页签**

| 字段 | 选什么 | 关键说明 |
| --- | --- | --- |
| 订阅 / 资源组 / 名称 | `Azure for Students` / 新建 `yz-vm` / `yz2` | 相关资源放同一组，方便日后清理 |
| 区域与可用区 | **Japan East** → 可用区 → **区域 3** | ★ 必须选区域 3 才能搜到 `B2ats v2` |
| 映像与体系结构 | `Ubuntu Server 24.04 LTS - x64 Gen2`（x64） | 不要选 Arm |
| 大小 | **Standard B2ats v2**（2 vCPU，1 GiB 内存） | 点「查看所有大小」搜 `B2ats`，确认显示「有资格免费试用服务」 |
| 身份验证与用户名 | **SSH 公钥** / `azureuser` | 新建密钥对时会在创建环节下载 `.pem` 私钥，**务必保存好** |

![基本信息上半部分：订阅、资源组、区域与可用区 3](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/01-basic-top.png)

![基本信息下半部分：大小 B2ats v2 与 SSH 公钥](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/02-basic-size-ssh.png)

**② 磁盘页签**

| 字段 | 选什么 | 关键说明 |
| --- | --- | --- |
| OS 磁盘类型与大小 | `Premium SSD（本地冗余存储）` + **64 GiB（P6）** | ★ 必须选 P6 才走免费额度（30 GiB P4 反而收费） |
| 删除时随虚拟机一起删除 | 勾选 | 删机时不留残留磁盘扣费；数据磁盘不添加 |

![检查页中的磁盘与网络摘要：64 GiB 高级 SSD、加速网络开](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/03-disk-summary.png)

**③ 网络页签**

| 字段 | 选什么 | 关键说明 |
| --- | --- | --- |
| 虚拟网络与公共 IP | 均新建默认即可 | 默认 Standard 静态 IPv4 |
| 公共入站端口 | 允许所选端口，先勾选 **SSH (22)** | 代理端口等部署完再按第三节放行 |
| 加速网络 | **开** | ★ 代理场景建议开启，网络更快更稳 |

![网络页签：虚拟网络、公共 IP、SSH 22 与加速网络](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/04-network.png)

**④ 管理页签与创建**

- **管理页签**：**自动关闭**选 `关`、**备份**选 `关`（其余监视、高级、标记全部默认）。
- **检查 + 创建**：核对摘要（Japan East、可用区 3、`B2ats v2`、`64 GiB` Premium SSD）无误后点「创建」。若第 ① 步选了「生成新密钥对」，此时先下载保存 `.pem` 私钥；部署约 2~3 分钟完成后点「转到资源」记下**公共 IP 地址**。

![检查 + 创建页的配置摘要](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/05-review.png)

### 3. 登录并切换 root

连接虚拟机有两种常用方式，任选其一即可：

- **方式一：本地终端 SSH 登录**（Linux/macOS 若提示私钥权限过高，先执行 `chmod 600 私钥文件路径`）：

```bash
ssh -i 你的私钥文件路径 azureuser@<公共IP>
```

- **方式二：通过 Azure 门户的 Azure CLI 直接连接**（不想在本地折腾终端或私钥时最省事）：
  进入虚拟机页面左侧 **「连接」** → 找到 **「更多连接方式」** 卡片 → 点击 **「通过 Azure CLI 连接」**，即可在浏览器中快速连接到虚拟机。

![使用 Azure CLI 的 SSH 连接虚拟机](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/07-azure-cli-ssh.png)

Azure 的 Ubuntu 虚拟机默认锁定 `root` 密码，但 `azureuser` 有免密 sudo。运行 `233boy/sing-box` 必须使用 `root` 权限，登录后立即执行：

```bash
sudo -i
```

看到提示符变为 `root@yz2:~#` 即表示成功。

---

## 二、部署 233boy/sing-box 与 VLESS-REALITY

> 以下各步附带的终端输出为模拟示例（`203.0.113.10`、UUID 与密钥均为占位值，实际排版以脚本当时输出为准）。

### 1. 一键安装 sing-box

在 `root` 终端运行 [233boy/sing-box](https://github.com/233boy/sing-box) 官方一键安装脚本：

```bash
bash <(curl -L https://raw.githubusercontent.com/233boy/sing-box/master/install.sh)
```

安装完成后会注册 `sing-box` 与简写命令 `sb`。

> 注意：脚本安装结束时会**默认自动创建一个初始配置**（通常为 Hysteria2，走 UDP）。你可以先运行 `sb info` 查看默认配置名：
> - 如果不需要默认的 Hysteria2，用 `sb del <配置名>` 删掉它以免占用无用端口（若留作备用，记得去 Azure 安全组额外放行它的 UDP 端口）。
> - 如果 `sb info` 显示已经自动生成了 `VLESS-REALITY`，直接用 `sb port <配置名> 8888` 修改端口即可，无需删了重建。

**终端交互示例：**

```text
root@yz2:~# bash <(curl -L https://raw.githubusercontent.com/233boy/sing-box/master/install.sh)
... 正在检查系统环境 (Ubuntu 24.04 LTS x86_64) ...
... 正在下载并安装 sing-box 核心 ...
---------- 安装完成 ----------
默认配置已生成，可使用 sb 或 sing-box 命令管理！

# 查看并删除不需要的默认 Hysteria2 配置（如不需要）
root@yz2:~# sb info
当前配置列表：
1) Hysteria2-23456.json   [协议: Hysteria2 | 端口: 23456 | 状态: 运行中]

root@yz2:~# sb del Hysteria2-23456.json
已删除配置: Hysteria2-23456.json
正在重启 sing-box ... 成功
```

### 2. 添加 VLESS-REALITY 节点并开启 BBR

指定端口为 **`8888`**（方便和下一节的安全组规则统一，可任意设置）：

```bash
sb add reality 8888
```

如果想一并指定自动生成 UUID 和伪装域名（SNI），可用完整格式 `sb add reality [端口] [UUID或auto] [SNI域名]`：

```bash
sb add reality 8888 auto www.microsoft.com
```

> 参数提示：
> - 若直接输入 `sb add reality` 不带参数，脚本会随机分配端口，后续去 Azure 安全组放行时要以实际端口为准。
> - SNI 伪装域名须为**境外直连可达、支持 TLS 1.3 与 HTTP/2** 的真实网站域名（如 `www.microsoft.com`、`dl.google.com`、`www.apple.com`），不要填国内网站或已被屏蔽的域名。

**终端交互示例：**

```text
root@yz2:~# sb add reality 8888 auto www.microsoft.com
---------- VLESS-REALITY-8888.json ----------
协议 (protocol)   : vless
地址 (address)    : xx.xx.xx.xx
端口 (port)       : 8888
用户ID (id)       : 11111111-2222-3333-4444-555555555555
流控 (flow)       : xtls-rprx-vision
传输协议 (network): tcp
安全传输 (tls)    : reality
伪装域名 (sni)    : www.microsoft.com
指纹 (fp)         : chrome
公钥 (pbk)        : AbCdEfGhIjKlMnOpQrStUvWxYz0123456789ABCDEFG
```

Ubuntu 24.04 原生内核支持 BBR，顺手执行一键开启加速：

```bash
sb bbr
```

**终端交互示例：**

```text
root@yz2:~# sb bbr
BBR 加速已启用！
```

### 3. 导出 VLESS 节点链接

执行以下命令查看配置详情并获取 `vless://` 链接：

```bash
sb info
sb url reality
```

> 若配置名不是默认的 `reality` 或存在多个配置，可直接运行 `sb url` 查看全部链接，或 `sb url <配置名>`。

**终端交互示例：**

```text
root@yz2:~# sb url reality
---------- VLESS-REALITY-8888.json ----------
vless://11111111-2222-3333-4444-555555555555@203.0.113.10:8888?encryption=none&flow=xtls-rprx-vision&security=reality&sni=www.microsoft.com&fp=chrome&pbk=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789ABCDEFG&sid=a1b2c3d4&type=tcp#233boy-reality-203.0.113.10
```

复制输出的那一整行 `vless://...` 链接（包含 UUID、`pbk`、`sid` 等参数），不要截图或外发给他人；如果不慎泄露，可用 `sb uuid <配置名> auto` 重置 UUID 或删了重建。

---

## 三、Azure 安全组放行代理端口

脚本部署完成后，**必须在 Azure 外层防火墙放行对应 TCP 端口**，否则客户端无法连接：

1. 进入 Azure 门户的虚拟机页面 → 左侧 **「网络」** → 点击网络安全组名称（如 `yz2-nsg`）。
2. 进入 **「入站安全规则」** → 点击 **「添加」**，按下表填写：

| 字段 | 填写内容 | 说明 |
| --- | --- | --- |
| 源 | Any（Internet） | |
| 源端口范围 | `*` | |
| 目标 | Any | |
| 目标端口范围 | `8888` | 若上一步用了其他端口，这里填实际端口 |
| 协议 | **TCP** | VLESS-REALITY 基于 TCP |
| 操作 | 允许 | |
| 优先级 | `310` | 不与现有规则冲突即可 |
| 名称 | `allow-8888` | |

3. 保存后等待约 1 分钟生效。（Azure Ubuntu 24.04 默认未开启 `ufw`；如你手动开启过 `ufw`，需额外执行 `sudo ufw allow 8888/tcp`。）

![安全组入站规则：SSH 22 与 allow-8888](/assets/images/posts/Azure虚拟机创建与sing-box部署至魔法猫咪教程/06-nsg-8888.png)

---

## 四、在线转换为 Clash 配置并导入客户端

### 1. 选对 Clash 客户端（关键避坑）

原版 Clash（已停更的 Clash for Windows 原版、Clash Premium 等）**不支持 VLESS 与 REALITY**。请务必使用基于 **Mihomo（Clash.Meta）** 内核的客户端：
- **Windows / macOS / Linux**：**Clash Verge Rev**（推荐）
- **macOS**：ClashX Meta
- **Android**：Clash Meta for Android（CMFA）、FlClash

### 2. 通过史鹏涛在线转换器生成 `.yaml`

打开 **[VLESS 转 Clash / Mihomo 免费在线转换器](https://shipengtao.com/zh/tools/vless-to-clash/)**：

> 说明：该工具纯浏览器本地 JS 运行，**不会上传或保存你的节点链接**；并且会做严格参数校验，遇到不兼容字段会直接报错提醒，不会静默删减参数。生成的 YAML 默认包含基础分流规则（中国大陆 IP 直连，其余流量走节点）。

1. 将第二节复制的 `vless://...` 链接粘贴到页面输入框中（多个节点可每行一条）。
2. 点击 **「开始转换」**。
3. 在下方结果区点击 **「下载」** 保存为 `.yaml` 文件（如 `azure-yz2.yaml`），或点击 **「复制配置」**。

### 3. 导入 Clash Verge Rev 并测速验证

1. 打开 **Clash Verge Rev** → 左侧 **「订阅」（Profiles）**。
2. 由于得到的是本地文件而非远程订阅 URL，新建配置时选择 **「Local（本地配置）」**，选中刚下载的 `.yaml` 文件导入（若上一步点的是「复制配置」，可新建空白本地配置后粘贴保存）。
3. 在配置列表中**点击启用**该配置。
4. 切换到左侧 **「代理」（Proxies）**，点击测速图标测试节点延迟；能出现正常延迟数值即代表链路已通。
5. 切换到 **「设置」（Settings）**，开启 **「系统代理」（System Proxy）**，用浏览器访问 IP [查询网站](https://ip.net.coffee/) 确认出口IP 已变成 Azure 公共 IP。

---

## 五、常用 `sb` 命令速查与成本善后

### 1. 常用管理命令（需先 `sudo -i`）

| 命令 | 作用 |
| --- | --- |
| `sb` | 打开交互式管理面板 |
| `sb info` | 查看当前节点端口、UUID、SNI 等信息 |
| `sb url reality` / `sb qr reality` | 查看节点链接 / 终端二维码 |
| `sb port <配置名> <新端口>` | 更换端口（改完需同步修改 Azure 安全组规则） |
| `sb sni <配置名> <新域名>` | 更换 REALITY 伪装域名（SNI） |
| `sb status` / `sb restart` / `sb log` | 查看状态 / 重启服务 / 查看实时日志 |
| `sb update` / `sb del <配置名>` / `sb uninstall` | 更新 / 删除指定节点 / 彻底卸载 |

### 2. 计费核对与防扣费提醒

- **核对免费额度**：计费数据有延迟，创建**第二天**去 Azure「成本管理 + 计费」→「成本分析」确认计算显示 `B2ats v2 - Free`（¥0）、磁盘显示 `P6 Disks - Free`（¥0），只有公网 IP 在按约 ¥0.80/天扣费。
- **预算告警**：建议在「成本管理 → 预算」添加每月 ¥35 的告警，防止配置选错多扣钱。
- **删机清理**：日后不再使用时，删除虚拟机务必勾选连带删除 OS 磁盘与网络接口，并**手动删除闲置的公共 IP、安全组和虚拟网络**（闲置静态公共 IP 每月仍会扣约 ¥25）。

---

> **规范使用网络提示**：请严格遵守当地法律法规与微软 Azure 服务条款，本文内容仅用于个人学习、技术研究与开发测试等正当场景；节点请仅限本人自用，切勿公开分享、转售或用于 BT 下载、端口扫描等滥用行为（既容易触发学生订阅风控封号，也会迅速耗尽每月 15 GB 免费出站流量）。

---

## 六、常见问题

**Q1：导入后测速超时或连不上？**
依次排查：1) 客户端是否为 Mihomo 内核（非原版 Clash）；2) Azure 安全组是否放行了对应 **TCP** 端口；3) 本地电脑时间是否准确（REALITY 对时间误差较敏感，误差需在几分钟内）；4) SSH 上去执行 `sudo -i` 后用 `sb status` 和 `sb log` 检查服务是否正常启动。

**Q2：转换网页提示报错怎么办？**
检查是否多复制了换行、空格或前后注释，确保粘贴的是一整行标准的 `vless://...` 链接；也可以运行 `sb info` 核对服务端参数。

**Q3：服务端改了端口、SNI 或换了公网 IP，Clash 会自动更新吗？**
不会。本地 YAML 属于静态配置文件，修改后需要重新执行 `sb url reality` 拿新链接，再次通过转换器生成 `.yaml` 覆盖导入（或在 Clash Verge Rev 中右键编辑该配置）。
