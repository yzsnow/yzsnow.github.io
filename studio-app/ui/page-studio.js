/**
 * 「页面装修」可视化博客元素编辑与双模实时预览模块
 * 支持编辑 twilight.config.yaml 中的全部视觉页面元素 + 子页面内容（友链/项目/技能/时间线/日记），
 * 右侧提供「⚡ 即时可视化预览」（0ms 实时联动）与「🌐 真实 Astro 站点预览」（内嵌 localhost:4321 iframe）。
 */
window.initPageStudio = function initPageStudio(ctx) {
    const { invoke, showToast, escapeHtml, assetUrl, uploadImageFile, syncDevServerStatus } = ctx;
    const $ = (id) => document.getElementById(id);

    let cfg = null;
    let activeSubTab = "hero";
    let previewMode = "mockup"; // 'mockup' | 'real'
    let viewportMode = "desktop"; // 'desktop' | 'mobile'
    let currentCollection = "friends";
    let collectionItems = [];
    let activeItemId = null;

    const PRESET_NAV_PAGES = ["Home", "Archive", "Friends", "About", "Projects", "Skills", "Timeline", "Diary", "Albums"];
    const LEFT_WIDGET_OPTIONS = [
        { type: "directory", label: "文章目录树" },
        { type: "categories", label: "分类列表" },
        { type: "tags", label: "标签云" },
    ];
    const RIGHT_WIDGET_OPTIONS = [
        { type: "profile", label: "个人名片" },
        { type: "announcement", label: "站点公告" },
        { type: "toc", label: "正文目录 (TOC)" },
        { type: "statistics", label: "站点统计" },
    ];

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

    // 子标签页切换
    document.querySelectorAll(".sub-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
            activeSubTab = btn.dataset.subtab;
            document.querySelectorAll(".sub-tab-btn").forEach((b) =>
                b.classList.toggle("active", b === btn)
            );
            document.querySelectorAll(".studio-pane").forEach((p) =>
                p.classList.toggle("active", p.id === `studio-pane-${activeSubTab}`)
            );
            if (activeSubTab === "collections") {
                loadCollection(currentCollection);
            }
            renderMockup();
        });
    });

    // 预览模式切换（即时模拟 / 真实 Astro）
    document.querySelectorAll("[data-preview-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            previewMode = btn.dataset.previewMode;
            document.querySelectorAll("[data-preview-mode]").forEach((b) =>
                b.classList.toggle("active", b === btn)
            );
            $("mockupBrowser").style.display = previewMode === "mockup" ? "block" : "none";
            $("realIframeWrap").style.display = previewMode === "real" ? "flex" : "none";
            $("realRouteBar").style.display = previewMode === "real" ? "flex" : "none";
            if (previewMode === "real") {
                refreshRealIframe();
            } else {
                renderMockup();
            }
        });
    });

    // 桌面 / 移动视口切换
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

    // 加载完整配置
    async function loadPageConfig() {
        try {
            cfg = await invoke("get_page_config");
            populateControls();
            renderMockup();
        } catch (err) {
            showToast(`加载页面配置失败：${err}`);
        }
    }

    function populateControls() {
        if (!cfg) return;

        // 1. 横幅与壁纸
        const hue = Number(getPath(cfg, ["site", "themeColor", "hue"], 250));
        $("psHueRange").value = hue;
        $("psHueNum").value = hue;
        $("psHueSwatch").style.background = `hsl(${hue}, 78%, 62%)`;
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

        // 2. 名片与公告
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

        // 3. 导航、卡片与侧边栏
        renderNavbarEditor();
        $("psCardCoverSide").value = getPath(cfg, ["post", "card", "cover", "side"], "left");
        $("psCardCoverWidth").value = getPath(cfg, ["post", "card", "cover", "width"], "33%");
        $("psCardShowContent").checked = Boolean(getPath(cfg, ["post", "card", "cover", "showContent"], true));
        $("psCardDefaultCover").checked = Boolean(getPath(cfg, ["post", "card", "cover", "showDefaultCover"], true));
        $("psCardTitleSize").value = getPath(cfg, ["post", "card", "titleSize"], "text-2xl");
        $("psLicenseEnable").checked = Boolean(getPath(cfg, ["post", "license", "enable"], true));
        $("psLicenseName").value = getPath(cfg, ["post", "license", "name"], "CC BY-NC-SA 4.0");
        renderSidebarWidgetsEditor();

        // 4. 页脚与特效挂件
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

    // 壁纸列表编辑器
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
                <button class="btn btn-xs btn-danger" type="button">删除</button>
            `;
            row.querySelector("input").addEventListener("input", (e) => {
                list[idx] = e.target.value.trim();
                row.querySelector("img").src = assetUrl(list[idx]);
                renderMockup();
            });
            row.querySelector("button").addEventListener("click", () => {
                list.splice(idx, 1);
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

    // 头像上传
    $("psUploadAvatarBtn").addEventListener("click", () => $("psAvatarInput").click());
    $("psAvatarInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file || !cfg) return;
        try {
            const res = await uploadImageFile(file, "uploads");
            setPath(cfg, ["profile", "avatar"], res.url);
            $("psAvatarUrl").value = res.url;
            $("psAvatarPreview").src = assetUrl(res.url);
            renderMockup();
            showToast("🖼 新头像已上传，保存后生效");
        } catch (err) {
            showToast(err.message);
        }
        e.target.value = "";
    });

    // 社交链接编辑器
    function renderProfileLinksEditor() {
        const links = ensurePath(cfg, ["profile", "links"], []);
        const box = $("psProfileLinks");
        box.innerHTML = "";
        links.forEach((item, idx) => {
            const el = document.createElement("div");
            el.className = "repeater-item";
            el.innerHTML = `
                <div class="repeater-row">
                    <input type="text" data-k="name" value="${escapeHtml(item.name || "")}" placeholder="名称 (如 GitHub)" style="width:110px;" />
                    <input type="text" data-k="icon" value="${escapeHtml(item.icon || "")}" placeholder="图标 (fa6-brands:github)" style="flex:1;" />
                    <button class="btn btn-xs btn-danger" type="button">删除</button>
                </div>
                <input type="text" data-k="url" value="${escapeHtml(item.url || "")}" placeholder="链接 URL" />
            `;
            el.querySelectorAll("input").forEach((inp) => {
                inp.addEventListener("input", () => {
                    links[idx][inp.dataset.k] = inp.value;
                    renderMockup();
                });
            });
            el.querySelector("button").addEventListener("click", () => {
                links.splice(idx, 1);
                renderProfileLinksEditor();
                renderMockup();
            });
            box.appendChild(el);
        });
    }

    $("psAddProfileLinkBtn").addEventListener("click", () => {
        const links = ensurePath(cfg, ["profile", "links"], []);
        links.push({ name: "新链接", icon: "fa6-solid:link", url: "https://" });
        renderProfileLinksEditor();
        renderMockup();
    });

    // 导航栏菜单编辑器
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
                        <span class="badge badge-pin">内置</span>
                        <select style="flex:1;">
                            ${PRESET_NAV_PAGES.map((p) => `<option value="${p}" ${p === item ? "selected" : ""}>${p}</option>`).join("")}
                        </select>
                        <button class="btn btn-xs" data-act="up" type="button">↑</button>
                        <button class="btn btn-xs" data-act="down" type="button">↓</button>
                        <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
                    </div>
                `;
                el.querySelector("select").addEventListener("change", (e) => {
                    links[idx] = e.target.value;
                    renderMockup();
                });
            } else {
                const childrenStr = Array.isArray(item.children)
                    ? item.children.map((c) => (typeof c === "string" ? c : c.name || "")).join(", ")
                    : "";
                el.innerHTML = `
                    <div class="repeater-row">
                        <span class="badge badge-draft">自定义</span>
                        <input type="text" data-k="name" value="${escapeHtml(item.name || "")}" placeholder="菜单名" style="width:110px;" />
                        <input type="text" data-k="url" value="${escapeHtml(item.url || "")}" placeholder="路径 /xxx/" style="flex:1;" />
                        <button class="btn btn-xs" data-act="up" type="button">↑</button>
                        <button class="btn btn-xs" data-act="down" type="button">↓</button>
                        <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
                    </div>
                    <input type="text" data-k="children" value="${escapeHtml(childrenStr)}" placeholder="子菜单（逗号分隔，如 Projects, Skills；留空则为普通链接）" />
                `;
                el.querySelectorAll("input").forEach((inp) => {
                    inp.addEventListener("input", () => {
                        if (inp.dataset.k === "children") {
                            const arr = inp.value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
                            if (arr.length) links[idx].children = arr;
                            else delete links[idx].children;
                        } else {
                            links[idx][inp.dataset.k] = inp.value;
                        }
                        renderMockup();
                    });
                });
            }
            el.querySelector('[data-act="up"]').addEventListener("click", () => {
                if (idx > 0) {
                    [links[idx - 1], links[idx]] = [links[idx], links[idx - 1]];
                    renderNavbarEditor();
                    renderMockup();
                }
            });
            el.querySelector('[data-act="down"]').addEventListener("click", () => {
                if (idx < links.length - 1) {
                    [links[idx + 1], links[idx]] = [links[idx], links[idx + 1]];
                    renderNavbarEditor();
                    renderMockup();
                }
            });
            el.querySelector('[data-act="del"]').addEventListener("click", () => {
                links.splice(idx, 1);
                renderNavbarEditor();
                renderMockup();
            });
            box.appendChild(el);
        });
    }

    $("psAddPresetNavBtn").addEventListener("click", () => {
        const links = ensurePath(cfg, ["navbar", "links"], []);
        links.push("Projects");
        renderNavbarEditor();
        renderMockup();
    });
    $("psAddCustomNavBtn").addEventListener("click", () => {
        const links = ensurePath(cfg, ["navbar", "links"], []);
        links.push({ name: "新菜单", url: "/custom/", icon: "material-symbols:star-outline" });
        renderNavbarEditor();
        renderMockup();
    });

    // 侧边栏组件开关编辑器
    function renderSidebarWidgetsEditor() {
        const leftList = ensurePath(cfg, ["sidebar", "components", "left"], []);
        const rightList = ensurePath(cfg, ["sidebar", "components", "right"], []);

        const renderSide = (containerId, options, arr) => {
            const box = $(containerId);
            box.innerHTML = "";
            options.forEach((opt) => {
                const exists = arr.some((w) => w.type === opt.type);
                const chip = document.createElement("label");
                chip.className = `widget-chip ${exists ? "enabled" : ""}`;
                chip.innerHTML = `<input type="checkbox" ${exists ? "checked" : ""} /> <span>${opt.label}</span>`;
                chip.querySelector("input").addEventListener("change", (e) => {
                    const idx = arr.findIndex((w) => w.type === opt.type);
                    if (e.target.checked && idx === -1) {
                        arr.push({ type: opt.type, position: opt.type === "profile" || opt.type === "announcement" ? "top" : "sticky" });
                    } else if (!e.target.checked && idx !== -1) {
                        arr.splice(idx, 1);
                    }
                    chip.classList.toggle("enabled", e.target.checked);
                    renderMockup();
                });
                box.appendChild(chip);
            });
        };
        renderSide("psLeftWidgets", LEFT_WIDGET_OPTIONS, leftList);
        renderSide("psRightWidgets", RIGHT_WIDGET_OPTIONS, rightList);
    }

    // 绑定所有即时响应表单控件
    function bindLive(id, eventName, handler) {
        const el = $(id);
        if (!el) return;
        el.addEventListener(eventName, () => {
            if (!cfg) return;
            handler(el);
            renderMockup();
        });
    }

    bindLive("psHueRange", "input", (el) => {
        const v = Number(el.value);
        $("psHueNum").value = v;
        $("psHueSwatch").style.background = `hsl(${v}, 78%, 62%)`;
        setPath(cfg, ["site", "themeColor", "hue"], v);
    });
    bindLive("psHueNum", "input", (el) => {
        const v = Math.max(0, Math.min(360, Number(el.value) || 0));
        $("psHueRange").value = v;
        $("psHueSwatch").style.background = `hsl(${v}, 78%, 62%)`;
        setPath(cfg, ["site", "themeColor", "hue"], v);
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
    bindLive("psCardCoverWidth", "input", (el) => setPath(cfg, ["post", "card", "cover", "width"], el.value.trim() || "33%"));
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

    // 保存页面装修配置
    async function savePageConfig() {
        if (!cfg) return;
        try {
            await invoke("save_page_config", { patch: cfg });
            showToast("✅ 页面元素修改已保存到 twilight.config.yaml");
            if (previewMode === "real") {
                setTimeout(refreshRealIframe, 500);
            }
        } catch (err) {
            showToast(`保存失败：${err}`);
        }
    }
    $("savePageStudioBtn").addEventListener("click", savePageConfig);
    $("reloadPageStudioBtn").addEventListener("click", loadPageConfig);

    // ---------------- 子页面 JSON 内容管理（友链/项目/技能/时间线/日记） ----------------
    const COLLECTION_TEMPLATES = {
        friends: { title: "新友链", imgurl: "https://avatars.githubusercontent.com/u/1?v=4", desc: "一句话简介", siteurl: "https://", tags: ["Blog"] },
        projects: { title: "新项目", description: "项目简介", image: "", category: "website", techStack: ["Astro", "TypeScript"], status: "completed", liveDemo: "", sourceCode: "", startDate: "2026-01-01", endDate: "", featured: true, tags: ["Personal Project"] },
        skills: { name: "Rust", description: "高性能系统编程语言", icon: "logos:rust", category: "backend", level: "intermediate", experience: { years: 1, months: 0 }, projects: [], color: "#DEA584" },
        timeline: { title: "新的里程碑", description: "阶段性记录", type: "project", startDate: "2026-01-01", endDate: "", skills: [], achievements: [], links: [], icon: "material-symbols:code", color: "#7C3AED", featured: true },
        diary: { title: "今日随笔", content: "记录此刻的想法...", date: new Date().toISOString(), images: [] },
    };

    async function loadCollection(name) {
        currentCollection = name;
        try {
            collectionItems = await invoke("list_content_collection", { collection: name });
            renderCollectionList();
            if (collectionItems.length > 0) {
                selectCollectionItem(collectionItems[0]);
            } else {
                startNewCollectionItem();
            }
            renderMockup();
        } catch (err) {
            showToast(`加载集合失败：${err}`);
        }
    }

    function renderCollectionList() {
        const box = $("psCollectionList");
        box.innerHTML = "";
        if (!collectionItems.length) {
            box.innerHTML = `<div style="padding:10px; text-align:center; color:var(--text-muted); font-size:12px;">暂无条目，点击上方“+ 新建条目”添加</div>`;
            return;
        }
        collectionItems.forEach((item) => {
            const label = item.data.title || item.data.name || item.id;
            const row = document.createElement("div");
            row.className = `collection-row ${item.id === activeItemId ? "active" : ""}`;
            row.innerHTML = `<span>${escapeHtml(label)}</span><span style="font-size:11px; color:var(--text-muted);">${escapeHtml(item.id)}</span>`;
            row.addEventListener("click", () => selectCollectionItem(item));
            box.appendChild(row);
        });
    }

    function selectCollectionItem(item) {
        activeItemId = item.id;
        $("psColItemId").value = item.id;
        $("psColItemJson").value = JSON.stringify(item.data, null, 2);
        $("psDelColItemBtn").style.display = "inline-flex";
        renderCollectionList();
    }

    function startNewCollectionItem() {
        activeItemId = null;
        const tpl = COLLECTION_TEMPLATES[currentCollection] || {};
        $("psColItemId").value = `${currentCollection}-${Date.now().toString().slice(-4)}.json`;
        $("psColItemJson").value = JSON.stringify(tpl, null, 2);
        $("psDelColItemBtn").style.display = "none";
        renderCollectionList();
    }

    $("psCollectionSelect").addEventListener("change", (e) => loadCollection(e.target.value));
    $("psNewColItemBtn").addEventListener("click", startNewCollectionItem);
    $("psColItemJson").addEventListener("input", () => {
        // 实时在右侧预览草稿改动
        renderMockup();
    });

    $("psSaveColItemBtn").addEventListener("click", async () => {
        const id = $("psColItemId").value.trim();
        if (!id) return showToast("请填写条目文件名");
        let parsed;
        try {
            parsed = JSON.parse($("psColItemJson").value);
        } catch (err) {
            return showToast(`JSON 格式有误：${err.message}`);
        }
        try {
            const savedId = await invoke("save_content_item", {
                collection: currentCollection,
                id,
                originalId: activeItemId,
                data: parsed,
            });
            activeItemId = savedId;
            showToast(`✅ 已保存到 src/content/${currentCollection}/${savedId}`);
            await loadCollection(currentCollection);
            if (previewMode === "real") setTimeout(refreshRealIframe, 500);
        } catch (err) {
            showToast(`保存失败：${err}`);
        }
    });

    $("psDelColItemBtn").addEventListener("click", async () => {
        if (!activeItemId) return;
        if (!confirm(`确定删除 ${currentCollection}/${activeItemId} 吗？`)) return;
        try {
            await invoke("delete_content_item", { collection: currentCollection, id: activeItemId });
            showToast("🗑 条目已删除");
            activeItemId = null;
            await loadCollection(currentCollection);
        } catch (err) {
            showToast(`删除失败：${err}`);
        }
    });

    // ---------------- 右侧⚡即时可视化模拟预览 ----------------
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
        const navHtml = navLinks.map((item) => {
            const label = typeof item === "string" ? item : (item.name || "菜单");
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

        // 如果当前在「子页面内容」子标签，则中间展示对应的子页面卡片实时预览！
        let mainBodyHtml = "";
        if (activeSubTab === "collections") {
            let previewItems = collectionItems.map((it) => it.data);
            try {
                const draft = JSON.parse($("psColItemJson").value);
                if (activeItemId) {
                    previewItems = collectionItems.map((it) => (it.id === activeItemId ? draft : it.data));
                } else {
                    previewItems = [draft, ...previewItems];
                }
            } catch {}

            const colLabelMap = { friends: "友情链接", projects: "项目展示", skills: "技能栈", timeline: "时间线", diary: "生活日记" };
            const cardsHtml = previewItems.map((d) => {
                const title = d.title || d.name || "未命名";
                const desc = d.desc || d.description || d.content || "";
                const badgeColor = d.color || accent;
                return `<div class="mock-card" style="border-left: 3px solid ${escapeHtml(badgeColor)};">
                    <div style="font-weight:700; font-size:13.5px; margin-bottom:4px; color:${escapeHtml(badgeColor)};">${escapeHtml(title)}</div>
                    <div style="font-size:12px; opacity:0.82; line-height:1.5;">${escapeHtml(desc)}</div>
                </div>`;
            }).join("");

            mainBodyHtml = `<div style="padding:16px;">
                <div style="font-weight:800; font-size:16px; margin-bottom:12px; color:${accent};">📌 ${colLabelMap[currentCollection] || currentCollection} 实时预览（共 ${previewItems.length} 项）</div>
                <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:10px;">${cardsHtml || '<div class="mock-card">暂无条目</div>'}</div>
            </div>`;
        } else {
            // 首页三栏实时预览
            const leftWidgets = getPath(cfg, ["sidebar", "components", "left"], []);
            const rightWidgets = getPath(cfg, ["sidebar", "components", "right"], []);
            const coverSide = getPath(cfg, ["post", "card", "cover", "side"], "left");
            const coverWidth = getPath(cfg, ["post", "card", "cover", "width"], "33%");
            const showContent = Boolean(getPath(cfg, ["post", "card", "cover", "showContent"], true));
            const titleSizeMap = { "text-xl": "15px", "text-2xl": "17px", "text-3xl": "20px" };
            const titlePx = titleSizeMap[getPath(cfg, ["post", "card", "titleSize"], "text-2xl")] || "17px";

            const leftHtml = leftWidgets.map((w) => {
                const titles = { directory: "📁 文章目录", categories: "📂 分类", tags: "🏷 标签" };
                return `<div class="mock-card" style="margin-bottom:10px;">
                    <div style="font-weight:700; font-size:12px; margin-bottom:6px; color:${accent};">${titles[w.type] || w.type}</div>
                    <div style="font-size:11.5px; opacity:0.75; line-height:1.7;">示例条目 A<br/>示例条目 B</div>
                </div>`;
            }).join("");

            const postsHtml = [
                { title: "Hello Twilight · 博客文章卡片预览", desc: "支持实时调整封面方向、宽度、标题字号与主题色相。", date: "2026-12-16" },
                { title: "第二篇示例文章", desc: "所见即所得，点击右上角保存即可写入 twilight.config.yaml。", date: "2026-12-14" },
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

            mainBodyHtml = `<div class="mock-grid">
                <div>${leftHtml || '<div class="mock-card" style="opacity:0.5;">左侧无组件</div>'}</div>
                <div>${postsHtml}</div>
                <div>${rightHtml || '<div class="mock-card" style="opacity:0.5;">右侧无组件</div>'}</div>
            </div>`;
        }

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
                ${mainBodyHtml}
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
    };
};
