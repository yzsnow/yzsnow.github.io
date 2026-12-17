/**
 * 「✨ 页面装修」极简可视化博客元素编辑与双模实时预览模块
 * - 主题色一键色卡（无需猜 Hue 数值）
 * - 社交链接：一键添加常用平台 + 中文图标下拉 + 误写图标前缀自动纠偏（彻底防止 fa6-solid:qq 报错）
 * - 导航栏菜单：中文内置页面名 + 复选框点选子菜单（无需手写英文逗号串）
 * - 卡片宽度、页脚快捷模板等去代码化简化控件
 */
window.initPageStudio = function initPageStudio(ctx) {
    const { invoke, showToast, escapeHtml, assetUrl, uploadImageFile, syncDevServerStatus, waitForDevServerReady, setDirty, onConfigSaved } = ctx;
    const $ = (id) => document.getElementById(id);

    let cfg = null;
    let activeSubTab = "hero";
    let previewMode = "mockup";
    let viewportMode = "desktop";
    let dirty = false;

    const HUE_PRESETS = [
        { name: "暮光紫", hue: 250 },
        { name: "晴空蓝", hue: 210 },
        { name: "翡翠青", hue: 168 },
        { name: "青草绿", hue: 140 },
        { name: "琥珀橙", hue: 32 },
        { name: "樱花粉", hue: 335 },
        { name: "绯红", hue: 355 },
    ];

    // 全部经过本仓库 @iconify-json/* 校验存在的图标
    const SOCIAL_PLATFORMS = [
        { key: "github", label: "GitHub", icon: "fa6-brands:github", placeholder: "https://github.com/你的用户名" },
        { key: "qq", label: "QQ", icon: "fa6-brands:qq", placeholder: "https://qm.qq.com/q/你的加群或名片链接" },
        { key: "bilibili", label: "哔哩哔哩", icon: "fa6-brands:bilibili", placeholder: "https://space.bilibili.com/你的UID" },
        { key: "weixin", label: "微信", icon: "fa6-brands:weixin", placeholder: "微信二维码页链接或微信号链接" },
        { key: "email", label: "邮箱", icon: "fa6-solid:envelope", placeholder: "mailto:yourname@example.com" },
        { key: "zhihu", label: "知乎", icon: "fa6-brands:zhihu", placeholder: "https://www.zhihu.com/people/..." },
        { key: "weibo", label: "微博", icon: "fa6-brands:weibo", placeholder: "https://weibo.com/..." },
        { key: "x", label: "X / Twitter", icon: "fa6-brands:x-twitter", placeholder: "https://x.com/..." },
        { key: "telegram", label: "Telegram", icon: "fa6-brands:telegram", placeholder: "https://t.me/..." },
        { key: "discord", label: "Discord", icon: "fa6-brands:discord", placeholder: "https://discord.gg/..." },
        { key: "steam", label: "Steam", icon: "fa6-brands:steam", placeholder: "https://steamcommunity.com/id/..." },
        { key: "rss", label: "RSS 订阅", icon: "fa6-solid:rss", placeholder: "/rss/" },
        { key: "web", label: "个人网站", icon: "fa6-solid:globe", placeholder: "https://..." },
    ];

    const BRAND_ICON_AUTOFIX = {
        "fa6-solid:qq": "fa6-brands:qq",
        "fa6-solid:github": "fa6-brands:github",
        "fa6-solid:bilibili": "fa6-brands:bilibili",
        "fa6-solid:weixin": "fa6-brands:weixin",
        "fa6-solid:weibo": "fa6-brands:weibo",
        "fa6-solid:zhihu": "fa6-brands:zhihu",
        "fa6-solid:telegram": "fa6-brands:telegram",
        "fa6-solid:discord": "fa6-brands:discord",
        "fa6-solid:steam": "fa6-brands:steam",
        "fa6-solid:x-twitter": "fa6-brands:x-twitter",
        "fa6-solid:youtube": "fa6-brands:youtube",
    };

    const PRESET_NAV_OPTIONS = [
        { value: "Home", label: "首页 (Home)" },
        { value: "Archive", label: "归档 (Archive)" },
        { value: "Projects", label: "项目展示 (Projects)" },
        { value: "Skills", label: "技能展示 (Skills)" },
        { value: "Timeline", label: "时间线 (Timeline)" },
        { value: "Diary", label: "日记 (Diary)" },
        { value: "Albums", label: "相册 (Albums)" },
        { value: "Friends", label: "友情链接 (Friends)" },
        { value: "About", label: "关于本站 (About)" },
    ];

    const NAV_ICON_OPTIONS = [
        { value: "material-symbols:explore-outline-rounded", label: "🧭 探索" },
        { value: "material-symbols:star-outline", label: "⭐ 精选" },
        { value: "material-symbols:code", label: "💻 技术" },
        { value: "material-symbols:bookmark-outline", label: "🔖 收藏" },
        { value: "material-symbols:lightbulb-outline", label: "💡 灵感" },
        { value: "fa6-solid:link", label: "🔗 链接" },
    ];

    const LEFT_WIDGET_OPTIONS = [
        { type: "directory", label: "📁 目录导航" },
        { type: "categories", label: "📂 文章分类" },
        { type: "tags", label: "🏷 标签云" },
    ];
    const RIGHT_WIDGET_OPTIONS = [
        { type: "profile", label: "👤 个人名片" },
        { type: "announcement", label: "📢 站点公告" },
        { type: "toc", label: "📑 正文目录" },
        { type: "statistics", label: "📊 站点统计" },
    ];

    function markDirty(val) {
        dirty = Boolean(val);
        setDirty("studio", dirty);
    }

    function ensurePath(obj, keys, fallback) {
        let cur = obj;
        for (let i = 0; i < keys.length - 1; i++) {
            const k = keys[i];
            if (!cur[k] || typeof cur[k] !== "object") cur[k] = {};
            cur = cur[k];
        }
        const last = keys[keys.length - 1];
        if (cur[last] === undefined) cur[last] = fallback;
        return cur[last];
    }

    function setPath(obj, keys, val) {
        let cur = obj;
        for (let i = 0; i < keys.length - 1; i++) {
            const k = keys[i];
            if (!cur[k] || typeof cur[k] !== "object") cur[k] = {};
            cur = cur[k];
        }
        cur[keys[keys.length - 1]] = val;
    }

    function getPath(obj, keys, fallback = "") {
        let cur = obj;
        for (const k of keys) {
            if (cur == null || typeof cur !== "object" || !(k in cur)) return fallback;
            cur = cur[k];
        }
        return cur === undefined || cur === null ? fallback : cur;
    }

    // 渲染一键主题色卡
    function renderHuePresets() {
        const box = $("psHuePresets");
        if (!box) return;
        const curHue = Number(getPath(cfg, ["site", "themeColor", "hue"], 250));
        box.innerHTML = "";
        HUE_PRESETS.forEach((p) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `chip-pick-btn ${Math.abs(curHue - p.hue) <= 4 ? "active" : ""}`;
            btn.innerHTML = `<span style="display:inline-block;width:10px;height:10px;border-radius:99px;background:hsl(${p.hue},78%,60%);margin-right:4px;"></span>${p.name}`;
            btn.addEventListener("click", () => {
                setPath(cfg, ["site", "themeColor", "hue"], p.hue);
                $("psHueRange").value = p.hue;
                $("psHueNum").value = p.hue;
                $("psHueSwatch").style.background = `hsl(${p.hue}, 78%, 62%)`;
                markDirty(true);
                renderHuePresets();
                renderMockup();
            });
            box.appendChild(btn);
        });
    }

    // 渲染社交平台一键添加快捷栏
    function renderSocialQuickAdd() {
        const box = $("psSocialQuickAdd");
        if (!box) return;
        box.innerHTML = "";
        SOCIAL_PLATFORMS.forEach((p) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "chip-pick-btn";
            btn.textContent = `+ ${p.label}`;
            btn.addEventListener("click", () => {
                if (!cfg) return;
                const links = ensurePath(cfg, ["profile", "links"], []);
                links.push({ name: p.label, icon: p.icon, url: p.key === "rss" ? "/rss/" : "" });
                markDirty(true);
                renderProfileLinksEditor();
                renderMockup();
                showToast(`已添加「${p.label}」，填入你的链接即可`);
            });
            box.appendChild(btn);
        });
    }
    renderSocialQuickAdd();

    document.querySelectorAll(".sub-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            activeSubTab = btn.dataset.subtab;
            document.querySelectorAll(".sub-tab-btn").forEach((b) =>
                b.classList.toggle("active", b === btn)
            );
            document.querySelectorAll(".studio-pane").forEach((p) =>
                p.classList.toggle("active", p.id === `studio-pane-${activeSubTab}`)
            );
            renderMockup();
        });
    });

    document.querySelectorAll("[data-preview-mode]").forEach((btn) => {
        btn.addEventListener("click", async () => {
            previewMode = btn.dataset.previewMode;
            document.querySelectorAll("[data-preview-mode]").forEach((b) =>
                b.classList.toggle("active", b === btn)
            );
            $("mockupBrowser").style.display = previewMode === "mockup" ? "block" : "none";
            $("realIframeWrap").style.display = previewMode === "real" ? "flex" : "none";
            $("realRouteBar").style.display = previewMode === "real" ? "flex" : "none";
            if (previewMode === "real") {
                const st = await syncDevServerStatus();
                if (st.ready) {
                    refreshRealIframe();
                } else {
                    if (!st.running) {
                        await invoke("start_dev_server");
                        await syncDevServerStatus();
                        showToast("正在启动真实站点预览服务，就绪后自动加载（约 15~25 秒）...");
                    } else {
                        showToast("本地预览服务启动中，就绪后将自动加载页面...");
                    }
                    if (waitForDevServerReady) {
                        waitForDevServerReady({ onReady: refreshRealIframe });
                    }
                }
            } else {
                renderMockup();
            }
        });
    });

    document.querySelectorAll("[data-viewport]").forEach((btn) => {
        btn.addEventListener("click", () => {
            viewportMode = btn.dataset.viewport;
            document.querySelectorAll("[data-viewport]").forEach((b) =>
                b.classList.toggle("active", b === btn)
            );
            $("mockupBrowser").classList.toggle("mobile-view", viewportMode === "mobile");
            $("realPreviewIframe").classList.toggle("mobile-view", viewportMode === "mobile");
        });
    });

    function refreshRealIframe() {
        const route = $("realRouteSelect").value || "/";
        const iframe = $("realPreviewIframe");
        iframe.src = `http://127.0.0.1:4321${route}${route.includes("?") ? "&" : "?"}_t=${Date.now()}`;
    }

    $("realRouteSelect").addEventListener("change", refreshRealIframe);
    $("refreshRealIframeBtn").addEventListener("click", refreshRealIframe);
    $("startDevFromStudioBtn").addEventListener("click", async () => {
        try {
            await invoke("start_dev_server");
            await syncDevServerStatus();
            showToast("🚀 正在启动本地 Astro 预览服务，约 3~5 秒后自动刷新...");
            setTimeout(refreshRealIframe, 4200);
        } catch (err) {
            showToast(`启动失败：${err}`);
        }
    });

    async function loadPageConfig({ force = false } = {}) {
        if (dirty && !force) return;
        try {
            cfg = await invoke("get_page_config");
            populateControls();
            markDirty(false);
            renderMockup();
        } catch (err) {
            showToast(`加载页面配置失败：${err}`);
        }
    }

    function populateControls() {
        if (!cfg) return;

        const hue = Number(getPath(cfg, ["site", "themeColor", "hue"], 250));
        $("psHueRange").value = hue;
        $("psHueNum").value = hue;
        $("psHueSwatch").style.background = `hsl(${hue}, 78%, 62%)`;
        renderHuePresets();

        $("psDefaultTheme").value = getPath(cfg, ["site", "defaultTheme"], "dark");
        $("psWallpaperMode").value = getPath(cfg, ["site", "wallpaper", "mode"], "banner");
        $("psWallpaperPos").value = getPath(cfg, ["site", "wallpaper", "position"], "center");
        $("psHomeTextEnable").checked = Boolean(getPath(cfg, ["site", "wallpaper", "banner", "homeText", "enable"], true));
        $("psBannerTitle").value = getPath(cfg, ["site", "wallpaper", "banner", "homeText", "title"], "");
        const subs = getPath(cfg, ["site", "wallpaper", "banner", "homeText", "subtitle"], []);
        $("psBannerSubtitles").value = Array.isArray(subs) ? subs.join("\n") : String(subs || "");
        $("psTypewriterEnable").checked = Boolean(getPath(cfg, ["site", "wallpaper", "banner", "homeText", "typewriter", "enable"], true));
        $("psWavesEnable").checked = Boolean(getPath(cfg, ["site", "wallpaper", "banner", "waves", "enable"], true));
        $("psNavTrans").value = getPath(cfg, ["site", "wallpaper", "banner", "navbar", "transparentMode"], "semifull");
        $("psCarouselEnable").checked = Boolean(getPath(cfg, ["site", "wallpaper", "carousel", "enable"], true));
        $("psCarouselInterval").value = Number(getPath(cfg, ["site", "wallpaper", "carousel", "interval"], 3.6));
        $("psFsOpacity").value = Number(getPath(cfg, ["site", "wallpaper", "fullscreen", "opacity"], 0.9));
        $("psFsBlur").value = Number(getPath(cfg, ["site", "wallpaper", "fullscreen", "blur"], 1));
        renderWallpaperList("desktop");
        renderWallpaperList("mobile");

        const avatar = getPath(cfg, ["profile", "avatar"], "/assets/images/avatar.jpg");
        $("psAvatarUrl").value = avatar;
        $("psAvatarPreview").src = assetUrl(avatar);
        $("psProfileName").value = getPath(cfg, ["profile", "name"], "");
        $("psProfileBio").value = getPath(cfg, ["profile", "bio"], "");
        renderProfileLinksEditor();

        $("psAnnTitle").value = getPath(cfg, ["announcement", "title"], "");
        $("psAnnContent").value = getPath(cfg, ["announcement", "content"], "");
        $("psAnnClosable").checked = Boolean(getPath(cfg, ["announcement", "closable"], true));
        $("psAnnLinkEnable").checked = Boolean(getPath(cfg, ["announcement", "link", "enable"], false));
        $("psAnnLinkText").value = getPath(cfg, ["announcement", "link", "text"], "");
        $("psAnnLinkUrl").value = getPath(cfg, ["announcement", "link", "url"], "");

        renderNavbarEditor();
        $("psCardCoverSide").value = getPath(cfg, ["post", "card", "cover", "side"], "left");
        const cw = getPath(cfg, ["post", "card", "cover", "width"], "33%");
        $("psCardCoverWidth").value = ["25%", "33%", "40%", "50%"].includes(cw) ? cw : "33%";
        $("psCardShowContent").checked = Boolean(getPath(cfg, ["post", "card", "cover", "showContent"], true));
        $("psCardDefaultCover").checked = Boolean(getPath(cfg, ["post", "card", "cover", "showDefaultCover"], true));
        $("psCardTitleSize").value = getPath(cfg, ["post", "card", "titleSize"], "text-2xl");
        $("psLicenseEnable").checked = Boolean(getPath(cfg, ["post", "license", "enable"], true));
        $("psLicenseName").value = getPath(cfg, ["post", "license", "name"], "CC BY-NC-SA 4.0");
        renderSidebarWidgetsEditor();

        $("psFooterEnable").checked = Boolean(getPath(cfg, ["footer", "enable"], false));
        $("psFooterHtml").value = getPath(cfg, ["footer", "customHtml"], "");
        $("psFooterStartDate").value = getPath(cfg, ["footer", "siteStartDate"], "");
        $("psParticleEnable").checked = Boolean(getPath(cfg, ["particle", "enable"], true));
        $("psParticleNum").value = Number(getPath(cfg, ["particle", "particleNum"], 12));
        $("psMusicEnable").checked = Boolean(getPath(cfg, ["musicPlayer", "enable"], true));
        $("psMusicMode").value = getPath(cfg, ["musicPlayer", "mode"], "meting");
        $("psMusicAutoplay").checked = Boolean(getPath(cfg, ["musicPlayer", "autoplay"], false));
        $("psMusicServer").value = getPath(cfg, ["musicPlayer", "meting", "server"], "netease");
        $("psMusicId").value = String(getPath(cfg, ["musicPlayer", "meting", "id"], ""));
        $("psPioEnable").checked = Boolean(getPath(cfg, ["pio", "enable"], false));
        $("psPioPos").value = getPath(cfg, ["pio", "position"], "left");
        $("psPioWelcome").value = getPath(cfg, ["pio", "dialog", "welcome"], "Welcome!");
        $("psLoadingEnable").checked = Boolean(getPath(cfg, ["loadingOverlay", "enable"], true));
        $("psLoadingText").value = getPath(cfg, ["loadingOverlay", "title", "content"], "LOADING");
    }

    function renderWallpaperList(kind) {
        const list = ensurePath(cfg, ["site", "wallpaper", "src", kind], []);
        const container = $(kind === "desktop" ? "psDesktopWallpapers" : "psMobileWallpapers");
        container.innerHTML = "";
        list.forEach((url, idx) => {
            const row = document.createElement("div");
            row.className = "media-item";
            row.innerHTML = `
                <img class="media-thumb" src="${escapeHtml(assetUrl(url))}" onerror="this.style.opacity=0.2" />
                <input type="text" value="${escapeHtml(url)}" style="flex:1; font-size:12px;" />
                <button class="btn btn-xs" data-act="up" type="button" ${idx === 0 ? "disabled" : ""}>↑</button>
                <button class="btn btn-xs" data-act="down" type="button" ${idx === list.length - 1 ? "disabled" : ""}>↓</button>
                <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
            `;
            row.querySelector("input").addEventListener("input", (e) => {
                list[idx] = e.target.value.trim();
                row.querySelector("img").src = assetUrl(list[idx]);
                markDirty(true);
                renderMockup();
            });
            row.querySelector('[data-act="up"]').addEventListener("click", () => {
                if (idx > 0) { [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]]; markDirty(true); renderWallpaperList(kind); renderMockup(); }
            });
            row.querySelector('[data-act="down"]').addEventListener("click", () => {
                if (idx < list.length - 1) { [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]]; markDirty(true); renderWallpaperList(kind); renderMockup(); }
            });
            row.querySelector('[data-act="del"]').addEventListener("click", () => {
                list.splice(idx, 1);
                markDirty(true);
                renderWallpaperList(kind);
                renderMockup();
            });
            container.appendChild(row);
        });
    }

    async function handleWallpaperUpload(kind, file) {
        if (!file || !cfg) return;
        try {
            const res = await uploadImageFile(file, "uploads");
            const list = ensurePath(cfg, ["site", "wallpaper", "src", kind], []);
            list.push(res.url);
            markDirty(true);
            renderWallpaperList(kind);
            renderMockup();
            showToast(`🖼 已上传并添加到${kind === "desktop" ? "桌面" : "移动"}壁纸列表`);
        } catch (err) {
            showToast(err.message);
        }
    }

    $("psAddDesktopWpBtn").addEventListener("click", () => $("psDesktopWpInput").click());
    $("psDesktopWpInput").addEventListener("change", (e) => {
        handleWallpaperUpload("desktop", e.target.files[0]);
        e.target.value = "";
    });
    $("psAddMobileWpBtn").addEventListener("click", () => $("psMobileWpInput").click());
    $("psMobileWpInput").addEventListener("change", (e) => {
        handleWallpaperUpload("mobile", e.target.files[0]);
        e.target.value = "";
    });

    $("psUploadAvatarBtn").addEventListener("click", () => $("psAvatarInput").click());
    $("psAvatarInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file || !cfg) return;
        try {
            const res = await uploadImageFile(file, "uploads");
            setPath(cfg, ["profile", "avatar"], res.url);
            $("psAvatarUrl").value = res.url;
            $("psAvatarPreview").src = assetUrl(res.url);
            markDirty(true);
            renderMockup();
            showToast("🖼 新头像已上传，保存或推送后生效");
        } catch (err) {
            showToast(err.message);
        }
        e.target.value = "";
    });

    // 简化后的社交链接编辑器：下拉选平台图标，彻底告别手敲 fa6-brands:...
    function renderProfileLinksEditor() {
        const links = ensurePath(cfg, ["profile", "links"], []);
        const box = $("psProfileLinks");
        box.innerHTML = "";
        if (!links.length) {
            box.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:8px; text-align:center;">点击上方平台按钮即可一键添加社交图标</div>`;
            return;
        }
        links.forEach((item, idx) => {
            const matched = SOCIAL_PLATFORMS.find((p) => p.icon === item.icon);
            const selectedVal = matched ? matched.icon : "__custom__";
            const el = document.createElement("div");
            el.className = "repeater-item";
            el.innerHTML = `
                <div class="repeater-row">
                    <select data-role="iconSelect" style="width:124px;">
                        ${SOCIAL_PLATFORMS.map((p) => `<option value="${p.icon}" ${selectedVal === p.icon ? "selected" : ""}>${p.label}</option>`).join("")}
                        <option value="__custom__" ${selectedVal === "__custom__" ? "selected" : ""}>自定义图标...</option>
                    </select>
                    <input type="text" data-k="name" value="${escapeHtml(item.name || "")}" placeholder="显示名称" style="flex:1;" />
                    <button class="btn btn-xs" data-act="up" type="button" ${idx === 0 ? "disabled" : ""}>↑</button>
                    <button class="btn btn-xs" data-act="down" type="button" ${idx === links.length - 1 ? "disabled" : ""}>↓</button>
                    <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
                </div>
                <input type="text" data-k="url" value="${escapeHtml(item.url || "")}" placeholder="${escapeHtml(matched ? matched.placeholder : "链接地址 https://...")}" />
                <input type="text" data-k="icon" value="${escapeHtml(item.icon || "")}" placeholder="自定义 Iconify 图标名（如 fa6-brands:qq）" style="display:${selectedVal === "__custom__" ? "block" : "none"}; font-size:12px;" />
            `;
            const iconSelect = el.querySelector('[data-role="iconSelect"]');
            const customIconInp = el.querySelector('input[data-k="icon"]');
            const nameInp = el.querySelector('input[data-k="name"]');
            const urlInp = el.querySelector('input[data-k="url"]');

            iconSelect.addEventListener("change", () => {
                if (iconSelect.value === "__custom__") {
                    customIconInp.style.display = "block";
                    customIconInp.focus();
                } else {
                    customIconInp.style.display = "none";
                    links[idx].icon = iconSelect.value;
                    customIconInp.value = iconSelect.value;
                    const p = SOCIAL_PLATFORMS.find((x) => x.icon === iconSelect.value);
                    if (p) {
                        urlInp.placeholder = p.placeholder;
                        if (!nameInp.value.trim() || SOCIAL_PLATFORMS.some((x) => x.label === nameInp.value.trim())) {
                            nameInp.value = p.label;
                            links[idx].name = p.label;
                        }
                    }
                    markDirty(true);
                    renderMockup();
                }
            });
            nameInp.addEventListener("input", () => { links[idx].name = nameInp.value; markDirty(true); renderMockup(); });
            urlInp.addEventListener("input", () => { links[idx].url = urlInp.value.trim(); markDirty(true); renderMockup(); });
            customIconInp.addEventListener("input", () => { links[idx].icon = customIconInp.value.trim(); markDirty(true); });
            el.querySelector('[data-act="up"]').addEventListener("click", () => {
                if (idx > 0) { [links[idx - 1], links[idx]] = [links[idx], links[idx - 1]]; markDirty(true); renderProfileLinksEditor(); renderMockup(); }
            });
            el.querySelector('[data-act="down"]').addEventListener("click", () => {
                if (idx < links.length - 1) { [links[idx + 1], links[idx]] = [links[idx], links[idx + 1]]; markDirty(true); renderProfileLinksEditor(); renderMockup(); }
            });
            el.querySelector('[data-act="del"]').addEventListener("click", () => {
                links.splice(idx, 1);
                markDirty(true);
                renderProfileLinksEditor();
                renderMockup();
            });
            box.appendChild(el);
        });
    }

    // 简化后的导航栏菜单编辑器：中文下拉 + 子菜单勾选胶囊
    function renderNavbarEditor() {
        const links = ensurePath(cfg, ["navbar", "links"], []);
        const box = $("psNavbarLinks");
        box.innerHTML = "";
        links.forEach((item, idx) => {
            const isPreset = typeof item === "string";
            const el = document.createElement("div");
            el.className = "repeater-item";
            if (isPreset) {
                el.innerHTML = `
                    <div class="repeater-row">
                        <span class="badge badge-pin">内置页</span>
                        <select style="flex:1;">
                            ${PRESET_NAV_OPTIONS.map((p) => `<option value="${p.value}" ${p.value === item ? "selected" : ""}>${p.label}</option>`).join("")}
                        </select>
                        <button class="btn btn-xs" data-act="up" type="button">↑</button>
                        <button class="btn btn-xs" data-act="down" type="button">↓</button>
                        <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
                    </div>
                `;
                el.querySelector("select").addEventListener("change", (e) => {
                    links[idx] = e.target.value;
                    markDirty(true);
                    renderMockup();
                });
            } else {
                const curChildren = Array.isArray(item.children)
                    ? item.children.map((c) => (typeof c === "string" ? c : c.name || ""))
                    : [];
                el.innerHTML = `
                    <div class="repeater-row">
                        <span class="badge badge-draft">分组/外链</span>
                        <input type="text" data-k="name" value="${escapeHtml(item.name || "")}" placeholder="菜单名（如 探索）" style="width:96px;" />
                        <select data-k="icon" style="width:92px;">
                            ${NAV_ICON_OPTIONS.map((o) => `<option value="${o.value}" ${item.icon === o.value ? "selected" : ""}>${o.label}</option>`).join("")}
                        </select>
                        <input type="text" data-k="url" value="${escapeHtml(item.url || "")}" placeholder="/路径/" style="flex:1;" />
                        <button class="btn btn-xs" data-act="up" type="button">↑</button>
                        <button class="btn btn-xs" data-act="down" type="button">↓</button>
                        <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
                    </div>
                    <div style="font-size:11.5px; color:var(--text-muted); margin-top:2px;">包含下拉子页面（勾选即成为下拉菜单，全不选则为普通跳转）：</div>
                    <div class="chip-list" data-role="childChips"></div>
                `;
                el.querySelector('input[data-k="name"]').addEventListener("input", (e) => { links[idx].name = e.target.value; markDirty(true); renderMockup(); });
                el.querySelector('input[data-k="url"]').addEventListener("input", (e) => { links[idx].url = e.target.value.trim(); markDirty(true); renderMockup(); });
                el.querySelector('select[data-k="icon"]').addEventListener("change", (e) => { links[idx].icon = e.target.value; markDirty(true); });

                const childBox = el.querySelector('[data-role="childChips"]');
                PRESET_NAV_OPTIONS.filter((o) => o.value !== "Home").forEach((opt) => {
                    const checked = curChildren.includes(opt.value);
                    const chip = document.createElement("button");
                    chip.type = "button";
                    chip.className = `chip-pick-btn ${checked ? "active" : ""}`;
                    chip.textContent = opt.label.split(" ")[0];
                    chip.addEventListener("click", () => {
                        const arr = Array.isArray(links[idx].children) ? [...links[idx].children] : [];
                        const i = arr.indexOf(opt.value);
                        if (i >= 0) arr.splice(i, 1); else arr.push(opt.value);
                        if (arr.length) links[idx].children = arr;
                        else delete links[idx].children;
                        markDirty(true);
                        renderNavbarEditor();
                        renderMockup();
                    });
                    childBox.appendChild(chip);
                });
            }
            el.querySelector('[data-act="up"]').addEventListener("click", () => {
                if (idx > 0) { [links[idx - 1], links[idx]] = [links[idx], links[idx - 1]]; markDirty(true); renderNavbarEditor(); renderMockup(); }
            });
            el.querySelector('[data-act="down"]').addEventListener("click", () => {
                if (idx < links.length - 1) { [links[idx + 1], links[idx]] = [links[idx], links[idx + 1]]; markDirty(true); renderNavbarEditor(); renderMockup(); }
            });
            el.querySelector('[data-act="del"]').addEventListener("click", () => {
                links.splice(idx, 1); markDirty(true); renderNavbarEditor(); renderMockup();
            });
            box.appendChild(el);
        });
    }

    $("psAddPresetNavBtn").addEventListener("click", () => {
        const links = ensurePath(cfg, ["navbar", "links"], []);
        links.push("Projects");
        markDirty(true);
        renderNavbarEditor();
        renderMockup();
    });
    $("psAddCustomNavBtn").addEventListener("click", () => {
        const links = ensurePath(cfg, ["navbar", "links"], []);
        links.push({ name: "更多", url: "/exhibition/", icon: "material-symbols:explore-outline-rounded" });
        markDirty(true);
        renderNavbarEditor();
        renderMockup();
    });

    function renderSidebarWidgetsEditor() {
        const leftList = ensurePath(cfg, ["sidebar", "components", "left"], []);
        const rightList = ensurePath(cfg, ["sidebar", "components", "right"], []);

        const renderSide = (containerId, options, arr) => {
            const box = $(containerId);
            box.innerHTML = "";
            // 先按当前配置顺序展示已启用的组件（支持 ↑ / ↓ 调序），再展示未启用的组件
            const orderedEnabled = arr
                .map((w, idx) => ({ w, idx, opt: options.find((o) => o.type === w.type) }))
                .filter((x) => x.opt);
            const disabledOpts = options.filter((o) => !arr.some((w) => w.type === o.type));

            orderedEnabled.forEach(({ opt, idx }, pos) => {
                const row = document.createElement("div");
                row.className = "widget-order-row enabled";
                row.innerHTML = `
                    <label style="display:inline-flex; align-items:center; gap:7px; flex:1; cursor:pointer; color:var(--text-strong); font-size:12.5px;">
                        <input type="checkbox" checked /> <span>${opt.label}</span>
                    </label>
                    <button class="btn btn-xs" data-act="up" type="button" ${pos === 0 ? "disabled" : ""}>↑</button>
                    <button class="btn btn-xs" data-act="down" type="button" ${pos === orderedEnabled.length - 1 ? "disabled" : ""}>↓</button>
                `;
                row.querySelector("input").addEventListener("change", () => {
                    arr.splice(idx, 1);
                    markDirty(true);
                    renderSidebarWidgetsEditor();
                    renderMockup();
                });
                row.querySelector('[data-act="up"]').addEventListener("click", () => {
                    if (pos > 0) {
                        const prevIdx = orderedEnabled[pos - 1].idx;
                        [arr[prevIdx], arr[idx]] = [arr[idx], arr[prevIdx]];
                        markDirty(true);
                        renderSidebarWidgetsEditor();
                        renderMockup();
                    }
                });
                row.querySelector('[data-act="down"]').addEventListener("click", () => {
                    if (pos < orderedEnabled.length - 1) {
                        const nextIdx = orderedEnabled[pos + 1].idx;
                        [arr[nextIdx], arr[idx]] = [arr[idx], arr[nextIdx]];
                        markDirty(true);
                        renderSidebarWidgetsEditor();
                        renderMockup();
                    }
                });
                box.appendChild(row);
            });

            disabledOpts.forEach((opt) => {
                const row = document.createElement("div");
                row.className = "widget-order-row";
                row.innerHTML = `
                    <label style="display:inline-flex; align-items:center; gap:7px; flex:1; cursor:pointer; color:var(--text-muted); font-size:12.5px;">
                        <input type="checkbox" /> <span>${opt.label}（已隐藏）</span>
                    </label>
                `;
                row.querySelector("input").addEventListener("change", () => {
                    arr.push({ type: opt.type, position: opt.type === "profile" || opt.type === "announcement" ? "top" : "sticky" });
                    markDirty(true);
                    renderSidebarWidgetsEditor();
                    renderMockup();
                });
                box.appendChild(row);
            });
        };
        renderSide("psLeftWidgets", LEFT_WIDGET_OPTIONS, leftList);
        renderSide("psRightWidgets", RIGHT_WIDGET_OPTIONS, rightList);
    }

    // 页脚快捷模板
    $("psFooterTplBtn").addEventListener("click", () => {
        if (!cfg) return;
        const name = getPath(cfg, ["profile", "name"], "博主");
        const val = `由 ${name} 维护 · Stay Curious, Keep Building.`;
        $("psFooterEnable").checked = true;
        $("psFooterHtml").value = val;
        setPath(cfg, ["footer", "enable"], true);
        setPath(cfg, ["footer", "customHtml"], val);
        markDirty(true);
        renderMockup();
    });

    function bindLive(id, eventName, handler) {
        const el = $(id);
        if (!el) return;
        el.addEventListener(eventName, () => {
            if (!cfg) return;
            handler(el);
            markDirty(true);
            renderMockup();
        });
    }

    bindLive("psHueRange", "input", (el) => {
        const v = Number(el.value);
        $("psHueNum").value = v;
        $("psHueSwatch").style.background = `hsl(${v}, 78%, 62%)`;
        setPath(cfg, ["site", "themeColor", "hue"], v);
        renderHuePresets();
    });
    bindLive("psHueNum", "input", (el) => {
        const v = Math.max(0, Math.min(360, Number(el.value) || 0));
        $("psHueRange").value = v;
        $("psHueSwatch").style.background = `hsl(${v}, 78%, 62%)`;
        setPath(cfg, ["site", "themeColor", "hue"], v);
        renderHuePresets();
    });
    bindLive("psDefaultTheme", "change", (el) => setPath(cfg, ["site", "defaultTheme"], el.value));
    bindLive("psWallpaperMode", "change", (el) => setPath(cfg, ["site", "wallpaper", "mode"], el.value));
    bindLive("psWallpaperPos", "change", (el) => setPath(cfg, ["site", "wallpaper", "position"], el.value));
    bindLive("psHomeTextEnable", "change", (el) => setPath(cfg, ["site", "wallpaper", "banner", "homeText", "enable"], el.checked));
    bindLive("psBannerTitle", "input", (el) => setPath(cfg, ["site", "wallpaper", "banner", "homeText", "title"], el.value));
    bindLive("psBannerSubtitles", "input", (el) => {
        const lines = el.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        setPath(cfg, ["site", "wallpaper", "banner", "homeText", "subtitle"], lines);
    });
    bindLive("psTypewriterEnable", "change", (el) => setPath(cfg, ["site", "wallpaper", "banner", "homeText", "typewriter", "enable"], el.checked));
    bindLive("psWavesEnable", "change", (el) => setPath(cfg, ["site", "wallpaper", "banner", "waves", "enable"], el.checked));
    bindLive("psNavTrans", "change", (el) => setPath(cfg, ["site", "wallpaper", "banner", "navbar", "transparentMode"], el.value));
    bindLive("psCarouselEnable", "change", (el) => setPath(cfg, ["site", "wallpaper", "carousel", "enable"], el.checked));
    bindLive("psCarouselInterval", "input", (el) => setPath(cfg, ["site", "wallpaper", "carousel", "interval"], Number(el.value) || 3.6));
    bindLive("psFsOpacity", "input", (el) => setPath(cfg, ["site", "wallpaper", "fullscreen", "opacity"], Number(el.value)));
    bindLive("psFsBlur", "input", (el) => setPath(cfg, ["site", "wallpaper", "fullscreen", "blur"], Number(el.value)));

    bindLive("psAvatarUrl", "input", (el) => {
        setPath(cfg, ["profile", "avatar"], el.value.trim());
        $("psAvatarPreview").src = assetUrl(el.value.trim());
    });
    bindLive("psProfileName", "input", (el) => setPath(cfg, ["profile", "name"], el.value));
    bindLive("psProfileBio", "input", (el) => setPath(cfg, ["profile", "bio"], el.value));
    bindLive("psAnnTitle", "input", (el) => setPath(cfg, ["announcement", "title"], el.value));
    bindLive("psAnnContent", "input", (el) => setPath(cfg, ["announcement", "content"], el.value));
    bindLive("psAnnClosable", "change", (el) => setPath(cfg, ["announcement", "closable"], el.checked));
    bindLive("psAnnLinkEnable", "change", (el) => setPath(cfg, ["announcement", "link", "enable"], el.checked));
    bindLive("psAnnLinkText", "input", (el) => setPath(cfg, ["announcement", "link", "text"], el.value));
    bindLive("psAnnLinkUrl", "input", (el) => setPath(cfg, ["announcement", "link", "url"], el.value));

    bindLive("psCardCoverSide", "change", (el) => setPath(cfg, ["post", "card", "cover", "side"], el.value));
    bindLive("psCardCoverWidth", "change", (el) => setPath(cfg, ["post", "card", "cover", "width"], el.value));
    bindLive("psCardShowContent", "change", (el) => setPath(cfg, ["post", "card", "cover", "showContent"], el.checked));
    bindLive("psCardDefaultCover", "change", (el) => setPath(cfg, ["post", "card", "cover", "showDefaultCover"], el.checked));
    bindLive("psCardTitleSize", "change", (el) => setPath(cfg, ["post", "card", "titleSize"], el.value));
    bindLive("psLicenseEnable", "change", (el) => setPath(cfg, ["post", "license", "enable"], el.checked));
    bindLive("psLicenseName", "input", (el) => setPath(cfg, ["post", "license", "name"], el.value));

    bindLive("psFooterEnable", "change", (el) => setPath(cfg, ["footer", "enable"], el.checked));
    bindLive("psFooterHtml", "input", (el) => setPath(cfg, ["footer", "customHtml"], el.value));
    bindLive("psFooterStartDate", "change", (el) => setPath(cfg, ["footer", "siteStartDate"], el.value));
    bindLive("psParticleEnable", "change", (el) => setPath(cfg, ["particle", "enable"], el.checked));
    bindLive("psParticleNum", "input", (el) => setPath(cfg, ["particle", "particleNum"], Number(el.value) || 12));
    bindLive("psMusicEnable", "change", (el) => setPath(cfg, ["musicPlayer", "enable"], el.checked));
    bindLive("psMusicMode", "change", (el) => setPath(cfg, ["musicPlayer", "mode"], el.value));
    bindLive("psMusicAutoplay", "change", (el) => setPath(cfg, ["musicPlayer", "autoplay"], el.checked));
    bindLive("psMusicServer", "change", (el) => setPath(cfg, ["musicPlayer", "meting", "server"], el.value));
    bindLive("psMusicId", "input", (el) => setPath(cfg, ["musicPlayer", "meting", "id"], el.value.trim()));
    bindLive("psPioEnable", "change", (el) => setPath(cfg, ["pio", "enable"], el.checked));
    bindLive("psPioPos", "change", (el) => setPath(cfg, ["pio", "position"], el.value));
    bindLive("psPioWelcome", "input", (el) => setPath(cfg, ["pio", "dialog", "welcome"], el.value));
    bindLive("psLoadingEnable", "change", (el) => setPath(cfg, ["loadingOverlay", "enable"], el.checked));
    bindLive("psLoadingText", "input", (el) => setPath(cfg, ["loadingOverlay", "title", "content"], el.value));

    function sanitizeIconsBeforeSave() {
        const links = getPath(cfg, ["profile", "links"], []);
        if (Array.isArray(links)) {
            links.forEach((l) => {
                if (l && typeof l.icon === "string" && BRAND_ICON_AUTOFIX[l.icon]) {
                    l.icon = BRAND_ICON_AUTOFIX[l.icon];
                }
            });
        }
    }

    function buildScopedPatch() {
        sanitizeIconsBeforeSave();
        return {
            site: {
                themeColor: getPath(cfg, ["site", "themeColor"], {}),
                defaultTheme: getPath(cfg, ["site", "defaultTheme"], "dark"),
                wallpaper: getPath(cfg, ["site", "wallpaper"], {}),
                loadingOverlay: getPath(cfg, ["site", "loadingOverlay"], {}),
            },
            navbar: getPath(cfg, ["navbar"], {}),
            sidebar: getPath(cfg, ["sidebar"], {}),
            profile: getPath(cfg, ["profile"], {}),
            announcement: getPath(cfg, ["announcement"], {}),
            post: {
                card: getPath(cfg, ["post", "card"], {}),
                license: getPath(cfg, ["post", "license"], {}),
            },
            footer: getPath(cfg, ["footer"], {}),
            particle: getPath(cfg, ["particle"], {}),
            musicPlayer: getPath(cfg, ["musicPlayer"], {}),
            pio: getPath(cfg, ["pio"], {}),
        };
    }

    async function savePageConfig({ silent = false } = {}) {
        if (!cfg) return true;
        try {
            await invoke("save_page_config", { patch: buildScopedPatch() });
            markDirty(false);
            if (!silent) showToast("✅ 页面装修修改已保存");
            if (onConfigSaved) await onConfigSaved("studio");
            if (previewMode === "real") setTimeout(refreshRealIframe, 500);
            return true;
        } catch (err) {
            showToast(`保存页面装修失败：${err}`);
            return false;
        }
    }
    $("savePageStudioBtn").addEventListener("click", () => savePageConfig({ silent: false }));
    $("reloadPageStudioBtn").addEventListener("click", () => loadPageConfig({ force: true }));

    function renderMockup() {
        if (!cfg || previewMode !== "mockup") return;
        const canvas = $("mockupCanvas");
        const hue = Number(getPath(cfg, ["site", "themeColor", "hue"], 250));
        const accent = `hsl(${hue}, 78%, 62%)`;
        const accentSoft = `hsla(${hue}, 78%, 62%, 0.16)`;
        const siteTheme = getPath(cfg, ["site", "defaultTheme"], "dark") === "light" ? "light-site" : "dark-site";
        canvas.className = `mockup-canvas ${siteTheme}`;
        canvas.style.setProperty("--mock-accent", accent);

        const wpMode = getPath(cfg, ["site", "wallpaper", "mode"], "banner");
        const desktopWps = getPath(cfg, ["site", "wallpaper", "src", "desktop"], []);
        const firstWp = desktopWps.length ? assetUrl(desktopWps[0]) : "";
        const wpPos = getPath(cfg, ["site", "wallpaper", "position"], "center");
        const fsOpacity = Number(getPath(cfg, ["site", "wallpaper", "fullscreen", "opacity"], 0.9));
        const fsBlur = Number(getPath(cfg, ["site", "wallpaper", "fullscreen", "blur"], 1));

        const navLinks = getPath(cfg, ["navbar", "links"], []);
        const navLabelMap = Object.fromEntries(PRESET_NAV_OPTIONS.map((o) => [o.value, o.label.split(" ")[0]]));
        const navHtml = navLinks.map((item) => {
            const label = typeof item === "string" ? (navLabelMap[item] || item) : (item.name || "菜单");
            return `<span class="mock-nav-link" style="background:${accentSoft}; color:${accent};">${escapeHtml(label)}</span>`;
        }).join("");

        const siteTitle = getPath(cfg, ["site", "title"], "Twilight Blog");
        const bannerTitle = getPath(cfg, ["site", "wallpaper", "banner", "homeText", "title"], siteTitle);
        const bannerSubs = getPath(cfg, ["site", "wallpaper", "banner", "homeText", "subtitle"], []);
        const firstSub = Array.isArray(bannerSubs) && bannerSubs.length ? bannerSubs[0] : getPath(cfg, ["site", "subtitle"], "");
        const homeTextOn = Boolean(getPath(cfg, ["site", "wallpaper", "banner", "homeText", "enable"], true));
        const wavesOn = Boolean(getPath(cfg, ["site", "wallpaper", "banner", "waves", "enable"], true));

        const fsBgHtml = wpMode === "fullscreen" && firstWp
            ? `<div class="mockup-fs-bg" style="background-image:url('${escapeHtml(firstWp)}'); background-position:${escapeHtml(wpPos)}; opacity:${fsOpacity}; filter:blur(${fsBlur}px);"></div>`
            : "";

        const heroHtml = wpMode === "banner"
            ? `<div class="mock-hero" style="background-image:${firstWp ? `url('${escapeHtml(firstWp)}')` : `linear-gradient(135deg, hsl(${hue},60%,24%), hsl(${(hue + 40) % 360},60%,18%))`}; background-position:${escapeHtml(wpPos)};">
                ${homeTextOn ? `<div class="mock-hero-inner">
                    <div class="mock-hero-title">${escapeHtml(bannerTitle)}</div>
                    <div class="mock-hero-sub">${escapeHtml(firstSub)}${getPath(cfg, ["site", "wallpaper", "banner", "homeText", "typewriter", "enable"], true) ? " |" : ""}</div>
                </div>` : ""}
                ${wavesOn ? `<svg class="mock-waves" viewBox="0 0 1200 40" preserveAspectRatio="none"><path d="M0,18 C300,42 900,-4 1200,20 L1200,40 L0,40 Z" fill="${siteTheme === "light-site" ? "#f3f5fa" : "#12151f"}"></path></svg>` : ""}
               </div>`
            : "";

        const leftWidgets = getPath(cfg, ["sidebar", "components", "left"], []);
        const rightWidgets = getPath(cfg, ["sidebar", "components", "right"], []);
        const coverSide = getPath(cfg, ["post", "card", "cover", "side"], "left");
        const coverWidth = getPath(cfg, ["post", "card", "cover", "width"], "33%");
        const showContent = Boolean(getPath(cfg, ["post", "card", "cover", "showContent"], true));
        const titleSizeMap = { "text-xl": "15px", "text-2xl": "17px", "text-3xl": "20px" };
        const titlePx = titleSizeMap[getPath(cfg, ["post", "card", "titleSize"], "text-2xl")] || "17px";

        const leftHtml = leftWidgets.map((w) => {
            const titles = { directory: "📁 目录", categories: "📂 分类", tags: "🏷 标签" };
            return `<div class="mock-card" style="margin-bottom:10px;">
                <div style="font-weight:700; font-size:12px; margin-bottom:6px; color:${accent};">${titles[w.type] || w.type}</div>
                <div style="font-size:11.5px; opacity:0.75; line-height:1.7;">技能展示 / 文章 / 日记<br/>时间线 / 相册 / 项目</div>
            </div>`;
        }).join("");

        const postsHtml = [
            { title: "Hello Twilight · 博客文章卡片预览", desc: "支持实时调整封面方向、宽度、标题字号与主题色相。", date: "2026-12-16" },
            { title: "第二篇示例文章", desc: "所见即所得，点击保存或一键推送自动落盘生效。", date: "2026-12-14" },
        ].map((p) => `
            <div class="mock-post-card ${coverSide === "right" ? "cover-right" : ""}">
                <div class="mock-post-cover" style="width:${escapeHtml(coverWidth)}; background-image:${firstWp ? `url('${escapeHtml(firstWp)}')` : `linear-gradient(135deg, ${accent}, #38bdf8)`};"></div>
                <div class="mock-post-body">
                    <div style="font-weight:700; font-size:${titlePx}; margin-bottom:5px;">${escapeHtml(p.title)}</div>
                    <div style="font-size:11px; opacity:0.65; margin-bottom:6px;">📅 ${p.date} · 随笔</div>
                    ${showContent ? `<div style="font-size:12px; opacity:0.82; line-height:1.5;">${escapeHtml(p.desc)}</div>` : ""}
                </div>
            </div>
        `).join("");

        const avatar = assetUrl(getPath(cfg, ["profile", "avatar"], "/assets/images/avatar.jpg"));
        const pName = getPath(cfg, ["profile", "name"], "Author");
        const pBio = getPath(cfg, ["profile", "bio"], "");
        const pLinks = getPath(cfg, ["profile", "links"], []);
        const annTitle = getPath(cfg, ["announcement", "title"], "公告");
        const annContent = getPath(cfg, ["announcement", "content"], "");
        const annLinkOn = Boolean(getPath(cfg, ["announcement", "link", "enable"], false));
        const annLinkText = getPath(cfg, ["announcement", "link", "text"], "了解更多");

        const rightHtml = rightWidgets.map((w) => {
            if (w.type === "profile") {
                return `<div class="mock-card" style="margin-bottom:10px; text-align:center;">
                    <img class="mock-profile-avatar" src="${escapeHtml(avatar)}" onerror="this.style.opacity=0.25" />
                    <div style="font-weight:700; font-size:14px;">${escapeHtml(pName)}</div>
                    <div style="font-size:11.5px; opacity:0.78; margin:5px 0 8px;">${escapeHtml(pBio)}</div>
                    <div style="display:flex; justify-content:center; gap:5px; flex-wrap:wrap;">
                        ${pLinks.map((l) => `<span style="font-size:11px; padding:2px 7px; border-radius:6px; background:${accentSoft}; color:${accent};">${escapeHtml(l.name || "Link")}</span>`).join("")}
                    </div>
                </div>`;
            }
            if (w.type === "announcement") {
                return `<div class="mock-card" style="margin-bottom:10px;">
                    <div style="font-weight:700; font-size:12.5px; color:${accent}; margin-bottom:5px;">📢 ${escapeHtml(annTitle)}</div>
                    <div style="font-size:12px; opacity:0.85; line-height:1.5;">${escapeHtml(annContent)}</div>
                    ${annLinkOn ? `<div style="margin-top:7px; font-size:11.5px; color:${accent}; font-weight:600;">→ ${escapeHtml(annLinkText)}</div>` : ""}
                </div>`;
            }
            const names = { toc: "📑 正文目录", statistics: "📊 站点统计" };
            return `<div class="mock-card" style="margin-bottom:10px;">
                <div style="font-weight:700; font-size:12px; color:${accent};">${names[w.type] || w.type}</div>
            </div>`;
        }).join("");

        const floatingPills = [];
        if (getPath(cfg, ["musicPlayer", "enable"], false)) {
            floatingPills.push(`<span class="mock-pill">🎵 音乐播放器 (${escapeHtml(getPath(cfg, ["musicPlayer", "mode"], "meting"))})</span>`);
        }
        if (getPath(cfg, ["particle", "enable"], false)) {
            floatingPills.push(`<span class="mock-pill">✨ 粒子特效 ×${Number(getPath(cfg, ["particle", "particleNum"], 12))}</span>`);
        }
        if (getPath(cfg, ["pio", "enable"], false)) {
            floatingPills.push(`<span class="mock-pill">🐾 看板娘 Pio (${escapeHtml(getPath(cfg, ["pio", "position"], "left"))})</span>`);
        }
        if (getPath(cfg, ["loadingOverlay", "enable"], false)) {
            floatingPills.push(`<span class="mock-pill">⏳ 加载动画: ${escapeHtml(getPath(cfg, ["loadingOverlay", "title", "content"], "LOADING"))}</span>`);
        }

        const footerOn = Boolean(getPath(cfg, ["footer", "enable"], false));
        const footerHtml = getPath(cfg, ["footer", "customHtml"], "");
        const startDate = getPath(cfg, ["footer", "siteStartDate"], "");

        canvas.innerHTML = `
            ${fsBgHtml}
            <div class="mockup-content-layer">
                <div class="mock-nav" style="background:${siteTheme === "light-site" ? "rgba(255,255,255,0.72)" : "rgba(15,20,34,0.72)"};">
                    <div class="mock-nav-brand">
                        <span style="width:9px;height:9px;border-radius:99px;background:${accent};display:inline-block;"></span>
                        <span>${escapeHtml(siteTitle)}</span>
                    </div>
                    <div class="mock-nav-links">${navHtml}</div>
                </div>
                ${heroHtml}
                <div class="mock-grid">
                    <div>${leftHtml || '<div class="mock-card" style="opacity:0.5;">左侧无组件</div>'}</div>
                    <div>${postsHtml}</div>
                    <div>${rightHtml || '<div class="mock-card" style="opacity:0.5;">右侧无组件</div>'}</div>
                </div>
                ${floatingPills.length ? `<div class="mock-floating-row">${floatingPills.join("")}</div>` : ""}
                <div class="mock-footer">
                    <div>© ${escapeHtml(getPath(cfg, ["profile", "name"], "Author"))} ${startDate ? `· 运行自 ${escapeHtml(startDate)}` : ""}</div>
                    ${footerOn && footerHtml ? `<div style="margin-top:4px;">${footerHtml}</div>` : ""}
                </div>
            </div>
        `;
    }

    return {
        loadPageConfig,
        savePageConfig,
        renderMockup,
        isDirty: () => dirty,
    };
};
