(() => {
    const invoke = (cmd, args = {}) => window.__TAURI__.core.invoke(cmd, args);
    const $ = (id) => document.getElementById(id);

    let postsCache = [];
    let currentOriginalSlug = "";
    let currentPostOrder = null;
    let previewTimer = null;
    let aboutPreviewTimer = null;
    let currentWorkspacePath = "";
    let currentSiteUrl = "https://yzsnow.github.io/";
    let currentActionsUrl = "https://github.com/yzsnow/yzsnow.github.io/actions";
    let devServerRunning = false;
    let devServerReady = false;
    let devPollTimer = null;

    const SVG_SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>';
    const SVG_MOON = '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
    const SVG_PLAY = '<polygon points="6 3 20 12 6 21 6 3"/>';
    const SVG_STOP = '<rect x="6" y="6" width="12" height="12" rx="2"/>';

    const dirtyState = {
        posts: false,
        content: false,
        studio: false,
        settings: false,
        about: false,
    };

    const DIRTY_LABELS = {
        posts: "文章写作台",
        content: "目录内容",
        studio: "页面装修",
        settings: "站点与评论设置",
        about: "关于页",
    };

    function setDirty(key, val) {
        dirtyState[key] = Boolean(val);
        updateDirtyBadges();
    }

    function updateDirtyBadges() {
        const tabDirty = {
            posts: dirtyState.posts,
            content: dirtyState.content,
            studio: dirtyState.studio,
            settings: dirtyState.settings || dirtyState.about,
        };
        document.querySelectorAll(".rail-btn").forEach((btn) => {
            const t = btn.dataset.tab;
            btn.classList.toggle("has-dirty", Boolean(tabDirty[t]));
        });

        const dirtyKeys = Object.keys(dirtyState).filter((k) => dirtyState[k]);
        const banner = $("prePushDirtyBanner");
        if (banner) {
            if (dirtyKeys.length > 0) {
                banner.className = "dirty-banner warn";
                $("prePushDirtyText").textContent =
                    `检测到未保存改动：${dirtyKeys.map((k) => DIRTY_LABELS[k]).join("、")}（推送时会自动保存，也可先点右侧按钮立即保存）`;
                $("saveAllDirtyBtn").style.display = "inline-flex";
            } else {
                banner.className = "dirty-banner ok";
                $("prePushDirtyText").textContent = "所有编辑区改动均已落盘保存，可以放心构建并推送。";
                $("saveAllDirtyBtn").style.display = "none";
            }
        }
    }

    function showToast(msg) {
        const el = $("toast");
        el.textContent = msg;
        el.classList.add("show");
        clearTimeout(window.__toastTimer);
        window.__toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
    }

    function todayStr() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    function escapeHtml(str) {
        return String(str || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function safeEncodePath(p) {
        try {
            return encodeURI(decodeURI(p));
        } catch {
            return encodeURI(p);
        }
    }

    function assetUrl(url) {
        if (!url) return "";
        if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
        if (url.startsWith("/assets/")) return `http://twilight.localhost${safeEncodePath(url)}`;
        if (url.startsWith("assets/")) return `http://twilight.localhost/${safeEncodePath(url)}`;
        return url;
    }

    function getCurrentPostContentDir() {
        const slug = (currentOriginalSlug || $("fSlug")?.value || "").trim().replace(/\\/g, "/");
        const idx = slug.lastIndexOf("/");
        if (idx > 0) {
            return `posts/${slug.slice(0, idx)}`;
        }
        return "posts";
    }

    function rewritePreviewAssets(html, contentBaseDir = "") {
        return html.replace(/src=(["'])([^"']+)\1/g, (full, q, rawSrc) => {
            const src = rawSrc.trim();
            if (!src || /^(https?:|data:|blob:|twilight:|\/\/)/i.test(src)) return full;
            if (src.startsWith("/")) {
                return `src=${q}http://twilight.localhost${safeEncodePath(src)}${q}`;
            }
            if (contentBaseDir) {
                const cleanRel = src.replace(/^\.\//, "").replace(/\\/g, "/");
                const prefix = contentBaseDir === "." ? "" : `${contentBaseDir.replace(/\/+$/, "")}/`;
                return `src=${q}http://twilight.localhost/__content__/${safeEncodePath(prefix + cleanRel)}${q}`;
            }
            return full;
        });
    }

    // 亮暗主题切换
    function applyTheme(theme) {
        const finalTheme = theme === "light" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", finalTheme);
        localStorage.setItem("twilight_studio_theme", finalTheme);
        $("themeIcon").innerHTML = finalTheme === "light" ? SVG_MOON : SVG_SUN;
        $("themeToggleBtn").title = finalTheme === "light" ? "切换至深色主题" : "切换至浅色主题";
    }
    applyTheme(localStorage.getItem("twilight_studio_theme") || "dark");
    $("themeToggleBtn").addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme");
        const next = cur === "light" ? "dark" : "light";
        applyTheme(next);
        showToast(next === "light" ? "已切换至浅色主题" : "已切换至深色主题");
    });

    function uploadImageFile(file, subdir = "uploads") {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = async () => {
                try {
                    const data = await invoke("upload_image", {
                        filename: file.name || "paste.png",
                        dataUrl: reader.result,
                        subdir,
                    });
                    resolve(data);
                } catch (err) {
                    reject(new Error(String(err)));
                }
            };
            reader.onerror = () => reject(new Error("读取图片失败"));
            reader.readAsDataURL(file);
        });
    }

    // ---------------- 同步滚动控制器 ----------------
    const postSync = window.createMarkdownSyncController($("fBody"), $("mdPreview"));
    const aboutSync = window.createMarkdownSyncController($("sAboutMd"), $("aboutPreview"));

    $("togglePostSyncBtn").addEventListener("click", () => {
        const next = !postSync.isEnabled();
        postSync.setEnabled(next);
        $("togglePostSyncBtn").textContent = next ? "同步滚动" : "同步已关";
        $("togglePostSyncBtn").classList.toggle("active", next);
    });

    async function syncDevServerStatus() {
        const st = await invoke("get_dev_server_status");
        devServerRunning = Boolean(st.running);
        devServerReady = Boolean(st.ready);
        const btn = $("toggleDevServerBtn");
        btn.classList.toggle("running", devServerRunning);
        $("devServerIcon").innerHTML = devServerRunning ? SVG_STOP : SVG_PLAY;
        btn.title = devServerReady
            ? "本地预览服务运行中 (127.0.0.1:4321)，点击停止"
            : devServerRunning
                ? "本地预览服务正在启动中，请稍候..."
                : "启动本地 Astro 预览服务 (127.0.0.1:4321)";
        return st;
    }

    function waitForDevServerReady({ openWhenReady = false, onReady = null } = {}) {
        clearInterval(devPollTimer);
        let attempts = 0;
        devPollTimer = setInterval(async () => {
            attempts += 1;
            const st = await syncDevServerStatus();
            if (st.ready) {
                clearInterval(devPollTimer);
                devPollTimer = null;
                showToast("✅ 本地预览服务已就绪 (127.0.0.1:4321)");
                if (openWhenReady) {
                    invoke("open_external", { target: "http://127.0.0.1:4321/" });
                }
                if (typeof onReady === "function") onReady();
            } else if (!st.running || attempts >= 45) {
                clearInterval(devPollTimer);
                devPollTimer = null;
                if (!st.running) showToast("本地预览服务启动中断，请检查终端配置");
                else showToast("本地预览启动耗时较长，请稍后手动刷新 127.0.0.1:4321");
            }
        }, 1000);
    }

    const contentCenter = window.initContentCenter({
        invoke,
        showToast,
        escapeHtml,
        assetUrl,
        uploadImageFile,
        setDirty,
    });

    const pageStudio = window.initPageStudio({
        invoke,
        showToast,
        escapeHtml,
        assetUrl,
        uploadImageFile,
        syncDevServerStatus,
        waitForDevServerReady,
        setDirty,
        onConfigSaved: async () => {},
    });

    // 工作区管理
    async function refreshWorkspace() {
        const info = await invoke("get_workspace");
        currentWorkspacePath = info.path;
        $("workspacePathLabel").textContent = info.path;
        $("workspaceStatusDot").classList.toggle("invalid", !info.valid);
    }

    $("pickWorkspaceBtn").addEventListener("click", async () => {
        try {
            const picked = await invoke("pick_workspace");
            if (picked) {
                await refreshWorkspace();
                await loadPosts();
                await pageStudio.loadPageConfig({ force: true });
                await contentCenter.loadType();
                await loadSettings();
                if (postsCache.length > 0) await openPost(postsCache[0].slug);
                else resetNewPost();
                showToast("已切换博客仓库目录");
            }
        } catch (err) {
            showToast(`切换失败：${err}`);
        }
    });

    $("openWorkspaceDirBtn").addEventListener("click", async () => {
        if (currentWorkspacePath) await invoke("open_external", { target: currentWorkspacePath });
    });

    $("toggleDevServerBtn").addEventListener("click", async () => {
        try {
            if (devServerRunning) {
                clearInterval(devPollTimer);
                devPollTimer = null;
                await invoke("stop_dev_server");
                showToast("已停止本地 Astro 预览服务");
                await syncDevServerStatus();
            } else {
                const st = await invoke("start_dev_server");
                await syncDevServerStatus();
                if (st.ready) {
                    showToast("✅ 本地预览服务已就绪 (127.0.0.1:4321)");
                } else {
                    showToast("正在启动本地预览 (127.0.0.1:4321)，首次约 15~25 秒，就绪后将提示...");
                    waitForDevServerReady();
                }
            }
        } catch (err) {
            showToast(`操作失败：${err}`);
        }
    });

    $("openLocalPreviewBtn").addEventListener("click", async () => {
        try {
            const st = await syncDevServerStatus();
            if (st.ready) {
                await invoke("open_external", { target: "http://127.0.0.1:4321/" });
                return;
            }
            if (!st.running) {
                await invoke("start_dev_server");
                await syncDevServerStatus();
                showToast("正在自动启动本地预览服务，就绪后会自动打开浏览器（约 15~25 秒）...");
            } else {
                showToast("本地预览服务启动中，就绪后会自动打开浏览器...");
            }
            waitForDevServerReady({ openWhenReady: true });
        } catch (err) {
            showToast(`打开本地预览失败：${err}`);
        }
    });
    $("openOnlineBlogBtn").addEventListener("click", () => invoke("open_external", { target: currentSiteUrl }));
    $("openActionsBtn").addEventListener("click", () => invoke("open_external", { target: currentActionsUrl }));

    // 左侧导航栏切换
    let contentInitialized = false;
    async function switchTab(name) {
        const activeBtn = document.querySelector(`.rail-btn[data-tab="${name}"]`);
        document.querySelectorAll(".rail-btn").forEach((b) => b.classList.toggle("active", b === activeBtn));
        document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
        if (activeBtn && activeBtn.dataset.title) {
            $("topbarViewTitle").textContent = activeBtn.dataset.title;
        }

        if (name === "content" && !contentInitialized) {
            contentInitialized = true;
            await contentCenter.loadType("albums");
        }
        if (name === "studio") {
            await pageStudio.loadPageConfig({ force: false });
        }
        if (name === "settings") {
            if (!dirtyState.settings && !dirtyState.about) {
                await loadSettings();
            } else if (!dirtyState.settings) {
                await loadSettings({ onlyConfig: true });
            }
            setTimeout(() => aboutSync.syncNow(true), 60);
        }
        if (name === "publish") {
            updateDirtyBadges();
            await loadGitStatus();
        }
        if (name === "posts") {
            setTimeout(() => postSync.syncNow(true), 60);
        }
    }
    document.querySelectorAll(".rail-btn").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    $("quickPublishTabBtn").addEventListener("click", () => switchTab("publish"));

    // 设置页内部子页切换（关于页 / 站点与评论）
    document.querySelectorAll("[data-settings-pane]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const target = btn.dataset.settingsPane;
            document.querySelectorAll("[data-settings-pane]").forEach((b) => b.classList.toggle("active", b === btn));
            document.querySelectorAll(".settings-subpane").forEach((p) => p.classList.toggle("active", p.id === `settings-pane-${target}`));
            if (target === "about") setTimeout(() => aboutSync.syncNow(true), 60);
        });
    });

    // ---------------- 1. 文章写作台 ----------------
    function updateWordStats() {
        const text = $("fBody").value || "";
        const words = text.replace(/\s+/g, "").length;
        const mins = Math.max(1, Math.ceil(words / 350));
        $("editorStats").textContent = `${words} 字 · 约 ${mins} 分钟`;
    }

    ["fTitle", "fSlug", "fPublished", "fCategory", "fTags", "fCover", "fDesc"].forEach((id) => {
        $(id).addEventListener("input", () => setDirty("posts", true));
    });
    ["fPinned", "fDraft"].forEach((id) => {
        $(id).addEventListener("change", () => setDirty("posts", true));
    });

    $("toggleMetaBtn").addEventListener("click", () => {
        const sec = $("metaSection");
        const collapsed = sec.classList.toggle("collapsed");
        $("toggleMetaBtn").textContent = collapsed ? "展开信息" : "收起信息";
        setTimeout(() => postSync.syncNow(true), 300);
    });

    $("toggleFocusBtn").addEventListener("click", () => {
        const layout = $("postsLayout");
        const focused = layout.classList.toggle("focus-mode");
        $("toggleFocusBtn").textContent = focused ? "退出专注" : "专注";
        setTimeout(() => postSync.syncNow(true), 300);
    });

    document.querySelectorAll("[data-view-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.viewMode;
            const split = $("editorSplit");
            split.classList.remove("mode-edit", "mode-preview");
            if (mode === "edit") split.classList.add("mode-edit");
            if (mode === "preview") split.classList.add("mode-preview");
            document.querySelectorAll("[data-view-mode]").forEach((b) => b.classList.toggle("active", b === btn));
            if (mode === "split") setTimeout(() => postSync.syncNow(true), 60);
        });
    });

    function insertAtCursor(textarea, text, onChanged) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const val = textarea.value;
        textarea.value = val.slice(0, start) + text + val.slice(end);
        textarea.selectionStart = textarea.selectionEnd = start + text.length;
        textarea.focus();
        onChanged();
    }

    function wrapSelection(textarea, prefix, suffix = "", placeholder = "", onChanged) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const val = textarea.value;
        const selected = val.slice(start, end) || placeholder;
        const replacement = prefix + selected + suffix;
        textarea.value = val.slice(0, start) + replacement + val.slice(end);
        const cursorStart = start + prefix.length;
        textarea.selectionStart = cursorStart;
        textarea.selectionEnd = cursorStart + selected.length;
        textarea.focus();
        onChanged();
    }

    function applyMdAction(ta, action, onChanged) {
        switch (action) {
            case "h1": wrapSelection(ta, "\n# ", "\n", "一级标题", onChanged); break;
            case "h2": wrapSelection(ta, "\n## ", "\n", "二级标题", onChanged); break;
            case "h3": wrapSelection(ta, "\n### ", "\n", "三级标题", onChanged); break;
            case "bold": wrapSelection(ta, "**", "**", "加粗文字", onChanged); break;
            case "italic": wrapSelection(ta, "*", "*", "斜体文字", onChanged); break;
            case "strike": wrapSelection(ta, "~~", "~~", "删除线", onChanged); break;
            case "inlineCode": wrapSelection(ta, "`", "`", "code", onChanged); break;
            case "quote": wrapSelection(ta, "\n> ", "\n", "引用内容", onChanged); break;
            case "ul": wrapSelection(ta, "\n- ", "\n", "列表项", onChanged); break;
            case "task": wrapSelection(ta, "\n- [ ] ", "\n", "待办事项", onChanged); break;
            case "codeBlock": wrapSelection(ta, "\n```ts\n", "\n```\n", "// 在此编写代码", onChanged); break;
            case "link": wrapSelection(ta, "[", "](https://)", "链接文字", onChanged); break;
            case "hr": insertAtCursor(ta, "\n---\n", onChanged); break;
            case "table":
                insertAtCursor(ta, "\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n", onChanged);
                break;
        }
    }

    document.querySelectorAll("[data-md]").forEach((btn) => {
        btn.addEventListener("click", () => {
            applyMdAction($("fBody"), btn.dataset.md, () => {
                setDirty("posts", true);
                updateWordStats();
                updatePreview(false);
            });
        });
    });

    $("fBody").addEventListener("keydown", (e) => {
        if (e.key === "Tab") {
            e.preventDefault();
            insertAtCursor($("fBody"), "    ", () => {
                setDirty("posts", true);
                updateWordStats();
                updatePreview(false);
            });
        }
    });

    async function loadPosts() {
        try {
            postsCache = await invoke("list_posts");
            renderPostList();
            renderPostTaxQuickPicks();
        } catch (err) {
            showToast(`加载文章列表失败：${err}`);
        }
    }

    function renderPostTaxQuickPicks() {
        const catSet = new Set(["技术", "随笔", "项目笔记"]);
        const tagSet = new Set();
        postsCache.forEach((p) => {
            if (p.category) catSet.add(p.category);
            (p.tags || []).forEach((t) => tagSet.add(t));
        });

        const catBox = $("postCatQuickPicks");
        if (catBox) {
            catBox.innerHTML = "";
            Array.from(catSet).slice(0, 8).forEach((cat) => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = `chip-pick-btn ${$("fCategory").value.trim() === cat ? "active" : ""}`;
                b.textContent = cat;
                b.addEventListener("click", () => {
                    $("fCategory").value = cat;
                    setDirty("posts", true);
                    renderPostTaxQuickPicks();
                });
                catBox.appendChild(b);
            });
        }

        const tagBox = $("postTagQuickPicks");
        if (tagBox) {
            const curTags = $("fTags").value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
            tagBox.innerHTML = "";
            Array.from(tagSet).slice(0, 12).forEach((tag) => {
                const active = curTags.includes(tag);
                const b = document.createElement("button");
                b.type = "button";
                b.className = `chip-pick-btn ${active ? "active" : ""}`;
                b.textContent = active ? `✓ ${tag}` : `+ ${tag}`;
                b.addEventListener("click", () => {
                    const next = $("fTags").value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
                    const idx = next.indexOf(tag);
                    if (idx >= 0) next.splice(idx, 1);
                    else next.push(tag);
                    $("fTags").value = next.join(", ");
                    setDirty("posts", true);
                    renderPostTaxQuickPicks();
                });
                tagBox.appendChild(b);
            });
        }
    }
    $("fCategory").addEventListener("input", renderPostTaxQuickPicks);
    $("fTags").addEventListener("input", renderPostTaxQuickPicks);

    function renderPostList() {
        const q = $("postSearchInput").value.trim().toLowerCase();
        const list = postsCache.filter((p) =>
            !q ||
            p.title.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            p.tags.join(" ").toLowerCase().includes(q) ||
            p.slug.toLowerCase().includes(q)
        );
        const draftCount = postsCache.filter((p) => p.draft).length;
        const hasCustomOrder = postsCache.some((p) => typeof p.order === "number");
        $("postCountLabel").textContent = `共 ${postsCache.length} 篇`;
        $("postStatsLabel").textContent = draftCount ? `草稿 ${draftCount}` : "全部已发布";
        $("resetPostOrderBtn").style.display = hasCustomOrder ? "inline-flex" : "none";

        const container = $("postList");
        container.innerHTML = "";
        if (list.length === 0) {
            container.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 12.5px;">暂无匹配文章</div>`;
            return;
        }
        const canReorder = !q && list.length > 1;
        list.forEach((p, idx) => {
            const div = document.createElement("div");
            div.className = `post-item ${p.slug === currentOriginalSlug ? "active" : ""}`;
            const prevSamePin = idx > 0 && list[idx - 1].pinned === p.pinned;
            const nextSamePin = idx < list.length - 1 && list[idx + 1].pinned === p.pinned;
            div.innerHTML = `
                <div class="post-item-row">
                    <div style="flex:1; min-width:0;">
                        <div class="post-item-title">
                            <span>${escapeHtml(p.title)}</span>
                            ${p.pinned ? '<span class="badge badge-pin">置顶</span>' : ""}
                            ${p.draft ? '<span class="badge badge-draft">草稿</span>' : ""}
                            ${typeof p.order === "number" ? `<span class="badge badge-order">#${p.order}</span>` : ""}
                        </div>
                        <div class="post-item-meta">
                            <span>${escapeHtml(p.category || "未分类")} · ${p.words}字</span>
                            <span>${escapeHtml(p.published)}</span>
                        </div>
                    </div>
                    ${canReorder ? `<div class="order-btns">
                        <button class="order-btn" data-dir="-1" title="上移" ${prevSamePin ? "" : "disabled"}>↑</button>
                        <button class="order-btn" data-dir="1" title="下移" ${nextSamePin ? "" : "disabled"}>↓</button>
                    </div>` : ""}
                </div>
            `;
            div.querySelectorAll(".order-btn").forEach((btn) => {
                btn.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    const targetIdx = idx + Number(btn.dataset.dir);
                    if (targetIdx < 0 || targetIdx >= postsCache.length) return;
                    const reordered = [...postsCache];
                    [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];
                    try {
                        await invoke("reorder_posts", { slugs: reordered.map((x) => x.slug), reset: false });
                        await loadPosts();
                        if (currentOriginalSlug) {
                            const cur = postsCache.find((x) => x.slug === currentOriginalSlug);
                            if (cur) currentPostOrder = cur.order ?? null;
                        }
                        showToast("已更新文章显示顺序");
                    } catch (err) {
                        showToast(`调整顺序失败：${err}`);
                    }
                });
            });
            div.addEventListener("click", async () => {
                if (dirtyState.posts && currentOriginalSlug && currentOriginalSlug !== p.slug) {
                    await saveCurrentPost({ silent: true });
                }
                openPost(p.slug);
            });
            container.appendChild(div);
        });
    }

    $("resetPostOrderBtn").addEventListener("click", async () => {
        try {
            await invoke("reorder_posts", { slugs: postsCache.map((p) => p.slug), reset: true });
            currentPostOrder = null;
            await loadPosts();
            showToast("已恢复文章默认按日期排序");
        } catch (err) {
            showToast(`重置失败：${err}`);
        }
    });

    async function openPost(slug) {
        try {
            const p = await invoke("get_post", { slug });
            currentOriginalSlug = p.slug;
            currentPostOrder = typeof p.order === "number" ? p.order : null;
            $("editorModeLabel").textContent = "编辑文章";
            $("currentSlugBadge").textContent = `posts/${p.slug}`;
            $("deletePostBtn").style.display = "inline-flex";
            $("fTitle").value = p.title;
            $("fSlug").value = p.slug;
            $("fPublished").value = p.published;
            $("fCategory").value = p.category;
            $("fTags").value = (p.tags || []).join(", ");
            $("fCover").value = p.cover || "";
            $("fDesc").value = p.description || "";
            $("fPinned").checked = Boolean(p.pinned);
            $("fDraft").checked = Boolean(p.draft);
            $("fBody").value = p.body || "";
            $("fBody").scrollTop = 0;
            setDirty("posts", false);
            renderPostList();
            renderPostTaxQuickPicks();
            updateWordStats();
            await updatePreview(true);
        } catch (err) {
            showToast(`读取文章失败：${err}`);
        }
    }

    function resetNewPost() {
        currentOriginalSlug = "";
        currentPostOrder = null;
        $("editorModeLabel").textContent = "新建文章";
        $("currentSlugBadge").textContent = "未保存";
        $("deletePostBtn").style.display = "none";
        $("fTitle").value = "";
        $("fSlug").value = "";
        $("fPublished").value = todayStr();
        $("fCategory").value = "随笔";
        $("fTags").value = "";
        $("fCover").value = "";
        $("fDesc").value = "";
        $("fPinned").checked = false;
        $("fDraft").checked = false;
        $("fBody").value = "## 正文标题\n\n在这里开始写作...\n";
        $("fBody").scrollTop = 0;
        setDirty("posts", false);
        renderPostList();
        renderPostTaxQuickPicks();
        updateWordStats();
        updatePreview(true);
    }

    async function updatePreview(immediate = true) {
        const markdown = $("fBody").value;
        try {
            const html = await invoke("render_markdown", { markdown, stripFrontmatter: false });
            postSync.applyPreviewHtml(html ? rewritePreviewAssets(html, getCurrentPostContentDir()) : "", { immediate });
        } catch (err) {
            console.error(err);
        }
    }

    $("fBody").addEventListener("input", () => {
        setDirty("posts", true);
        postSync.markDirty();
        updateWordStats();
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => updatePreview(true), 120);
    });

    async function saveCurrentPost({ silent = false } = {}) {
        const title = $("fTitle").value.trim();
        if (!title) {
            if (!silent) showToast("请先填写文章标题");
            return false;
        }
        const slug = $("fSlug").value.trim() || `${title.toLowerCase().replace(/\s+/g, "-")}.md`;
        const payload = {
            originalSlug: currentOriginalSlug || null,
            slug,
            title,
            published: $("fPublished").value || todayStr(),
            updated: null,
            category: $("fCategory").value.trim(),
            tags: $("fTags").value,
            cover: $("fCover").value.trim(),
            description: $("fDesc").value.trim(),
            pinned: $("fPinned").checked,
            draft: $("fDraft").checked,
            order: currentPostOrder,
            body: $("fBody").value,
        };
        try {
            const savedSlug = await invoke("save_post", { payload });
            currentOriginalSlug = savedSlug;
            $("fSlug").value = savedSlug;
            $("editorModeLabel").textContent = "编辑文章";
            $("currentSlugBadge").textContent = `posts/${savedSlug}`;
            $("deletePostBtn").style.display = "inline-flex";
            setDirty("posts", false);
            if (!silent) showToast("文章已保存");
            await loadPosts();
            return true;
        } catch (err) {
            showToast(`保存文章失败：${err}`);
            return false;
        }
    }

    $("savePostBtn").addEventListener("click", () => saveCurrentPost({ silent: false }));
    $("newPostBtn").addEventListener("click", resetNewPost);
    $("postSearchInput").addEventListener("input", renderPostList);

    $("deletePostBtn").addEventListener("click", async () => {
        if (!currentOriginalSlug) return;
        if (!confirm(`确定要删除文章 "${currentOriginalSlug}" 吗？此操作会直接删除本地文件。`)) return;
        try {
            await invoke("delete_post", { slug: currentOriginalSlug });
            showToast("文章已删除");
            resetNewPost();
            await loadPosts();
        } catch (err) {
            showToast(`删除失败：${err}`);
        }
    });

    $("importMdBtn").addEventListener("click", async () => {
        try {
            const imported = await invoke("import_local_markdown");
            if (!imported) return;
            resetNewPost();
            $("fSlug").value = imported.slug;
            $("fTitle").value = imported.title;
            $("fPublished").value = imported.published || todayStr();
            $("fCategory").value = imported.category || "随笔";
            $("fTags").value = (imported.tags || []).join(", ");
            $("fCover").value = imported.cover || "";
            $("fDesc").value = imported.description || "";
            $("fPinned").checked = Boolean(imported.pinned);
            $("fDraft").checked = Boolean(imported.draft);
            $("fBody").value = imported.body || "";
            setDirty("posts", true);
            renderPostTaxQuickPicks();
            updateWordStats();
            await updatePreview(true);

            const copied = imported.copiedImages || 0;
            const missing = imported.missingImages || [];
            if (missing.length > 0) {
                showToast(`已导入 ${imported.fileName}（迁移 ${copied} 张图，另有 ${missing.length} 张本地图未找到）`);
            } else if (copied > 0) {
                showToast(`已导入 ${imported.fileName}，并自动迁移 ${copied} 张本地图片！`);
            } else {
                showToast(`已导入 ${imported.fileName}，检查后保存即可`);
            }
        } catch (err) {
            showToast(`导入失败：${err}`);
        }
    });

    $("uploadImgBtn").addEventListener("click", () => $("uploadImgInput").click());
    $("uploadImgInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const data = await uploadImageFile(file);
            insertAtCursor($("fBody"), `\n${data.markdown}\n`, () => {
                setDirty("posts", true);
                updateWordStats();
                updatePreview(true);
            });
            showToast("图片已上传并插入正文");
        } catch (err) {
            showToast(err.message);
        }
        e.target.value = "";
    });

    $("uploadCoverBtn").addEventListener("click", () => $("uploadCoverInput").click());
    $("uploadCoverInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const data = await uploadImageFile(file);
            $("fCover").value = data.url;
            setDirty("posts", true);
            showToast("封面图已上传并填入");
        } catch (err) {
            showToast(err.message);
        }
        e.target.value = "";
    });

    $("fBody").addEventListener("paste", async (e) => {
        const items = e.clipboardData?.items || [];
        for (const item of items) {
            if (item.type.startsWith("image/")) {
                e.preventDefault();
                const file = item.getAsFile();
                if (file) {
                    try {
                        const data = await uploadImageFile(file);
                        insertAtCursor($("fBody"), `\n${data.markdown}\n`, () => {
                            setDirty("posts", true);
                            updateWordStats();
                            updatePreview(true);
                        });
                        showToast("剪贴板图片已自动上传并插入");
                    } catch (err) {
                        showToast(err.message);
                    }
                }
                break;
            }
        }
    });

    // ---------------- 4. 关于页 + 精简站点与评论设置 ----------------
    ["sTitle", "sSubtitle", "sURL", "sGiscusRepo", "sGiscusRepoId", "sGiscusCategory", "sGiscusCategoryId"].forEach((id) => {
        $(id).addEventListener("input", () => setDirty("settings", true));
    });
    $("sGiscusEnable").addEventListener("change", () => setDirty("settings", true));

    async function updateAboutPreview(immediate = true) {
        const markdown = $("sAboutMd").value || "";
        try {
            const html = await invoke("render_markdown", { markdown, stripFrontmatter: true });
            aboutSync.applyPreviewHtml(html ? rewritePreviewAssets(html, ".") : "", { immediate });
        } catch (err) {
            console.error(err);
        }
    }

    $("sAboutMd").addEventListener("input", () => {
        setDirty("about", true);
        aboutSync.markDirty();
        clearTimeout(aboutPreviewTimer);
        aboutPreviewTimer = setTimeout(() => updateAboutPreview(true), 120);
    });

    $("sAboutMd").addEventListener("keydown", (e) => {
        if (e.key === "Tab") {
            e.preventDefault();
            insertAtCursor($("sAboutMd"), "    ", () => {
                setDirty("about", true);
                updateAboutPreview(true);
            });
        }
    });

    $("sAboutMd").addEventListener("paste", async (e) => {
        const items = e.clipboardData?.items || [];
        for (const item of items) {
            if (item.type.startsWith("image/")) {
                e.preventDefault();
                const file = item.getAsFile();
                if (file) {
                    try {
                        const data = await uploadImageFile(file);
                        insertAtCursor($("sAboutMd"), `\n${data.markdown}\n`, () => {
                            setDirty("about", true);
                            updateAboutPreview(true);
                        });
                        showToast("剪贴板图片已上传并插入关于页");
                    } catch (err) {
                        showToast(err.message);
                    }
                }
                break;
            }
        }
    });

    document.querySelectorAll("[data-about-md]").forEach((btn) => {
        btn.addEventListener("click", () => {
            applyMdAction($("sAboutMd"), btn.dataset.aboutMd, () => {
                setDirty("about", true);
                updateAboutPreview(true);
            });
        });
    });

    document.querySelectorAll("[data-about-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.aboutMode;
            const split = $("aboutSplit");
            split.classList.remove("mode-edit", "mode-preview");
            if (mode === "edit") split.classList.add("mode-edit");
            if (mode === "preview") split.classList.add("mode-preview");
            document.querySelectorAll("[data-about-mode]").forEach((b) => b.classList.toggle("active", b === btn));
            if (mode === "split") setTimeout(() => aboutSync.syncNow(true), 60);
        });
    });

    $("aboutUploadImgBtn").addEventListener("click", () => $("aboutUploadImgInput").click());
    $("aboutUploadImgInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const data = await uploadImageFile(file);
            insertAtCursor($("sAboutMd"), `\n${data.markdown}\n`, () => {
                setDirty("about", true);
                updateAboutPreview(true);
            });
            showToast("图片已上传并插入关于页");
        } catch (err) {
            showToast(err.message);
        }
        e.target.value = "";
    });

    async function loadSettings({ onlyConfig = false } = {}) {
        try {
            const s = await invoke("get_settings");
            if (s.siteURL) currentSiteUrl = s.siteURL;
            $("sTitle").value = s.siteTitle;
            $("sSubtitle").value = s.siteSubtitle;
            $("sURL").value = s.siteURL;
            $("sGiscusEnable").checked = s.giscusEnable;
            $("sGiscusRepo").value = s.giscusRepo;
            $("sGiscusRepoId").value = s.giscusRepoId;
            $("sGiscusCategory").value = s.giscusCategory;
            $("sGiscusCategoryId").value = s.giscusCategoryId;
            setDirty("settings", false);
            if (!onlyConfig) {
                $("sAboutMd").value = s.aboutMarkdown;
                setDirty("about", false);
                await updateAboutPreview(true);
            }
        } catch (err) {
            showToast(`读取配置失败：${err}`);
        }
    }

    // 精确局部 patch 保存，与「页面装修」完全解耦，绝不互盖
    async function saveSettings({ silent = false } = {}) {
        const giscusEnable = $("sGiscusEnable").checked;
        const giscusRepo = $("sGiscusRepo").value.trim();
        const giscusRepoId = $("sGiscusRepoId").value.trim();
        const giscusCategory = $("sGiscusCategory").value.trim() || "Announcements";
        const giscusCategoryId = $("sGiscusCategoryId").value.trim();

        if (giscusEnable && (!giscusRepo || !giscusRepoId || !giscusCategory || !giscusCategoryId)) {
            showToast("启用 Giscus 必须填齐 Repo、Repo ID、Category 与 Category ID");
            return false;
        }

        const patch = {
            site: {
                title: $("sTitle").value.trim(),
                subtitle: $("sSubtitle").value.trim(),
                siteURL: $("sURL").value.trim(),
            },
            post: {
                comment: {
                    enable: giscusEnable,
                    provider: "giscus",
                    giscus: {
                        repo: giscusRepo,
                        repoId: giscusRepoId,
                        category: giscusCategory,
                        categoryId: giscusCategoryId,
                    },
                },
            },
        };
        try {
            await invoke("save_page_config", { patch });
            if (patch.site.siteURL) currentSiteUrl = patch.site.siteURL;
            setDirty("settings", false);
            if (!silent) showToast("站点信息与评论设置已保存");
            return true;
        } catch (err) {
            showToast(`保存站点设置失败：${err}`);
            return false;
        }
    }

    async function saveAboutOnly({ silent = false } = {}) {
        try {
            await invoke("save_about", { markdown: $("sAboutMd").value });
            setDirty("about", false);
            if (!silent) showToast("关于页已保存");
            return true;
        } catch (err) {
            showToast(`保存关于页失败：${err}`);
            return false;
        }
    }

    $("saveSettingsBtn").addEventListener("click", () => saveSettings({ silent: false }));
    $("saveAboutOnlyBtn").addEventListener("click", () => saveAboutOnly({ silent: false }));

    async function saveAllDirty() {
        const savedNames = [];
        if (dirtyState.posts) {
            const ok = await saveCurrentPost({ silent: true });
            if (!ok) return { ok: false, savedNames };
            savedNames.push("文章写作台");
        }
        if (dirtyState.content) {
            const ok = await contentCenter.saveCurrentItem({ silent: true });
            if (!ok) return { ok: false, savedNames };
            savedNames.push("目录内容");
        }
        if (dirtyState.studio) {
            const ok = await pageStudio.savePageConfig({ silent: true });
            if (!ok) return { ok: false, savedNames };
            savedNames.push("页面装修");
        }
        if (dirtyState.settings) {
            const ok = await saveSettings({ silent: true });
            if (!ok) return { ok: false, savedNames };
            savedNames.push("站点与评论设置");
        }
        if (dirtyState.about) {
            const ok = await saveAboutOnly({ silent: true });
            if (!ok) return { ok: false, savedNames };
            savedNames.push("关于页");
        }
        updateDirtyBadges();
        return { ok: true, savedNames };
    }

    $("saveAllDirtyBtn").addEventListener("click", async () => {
        const res = await saveAllDirty();
        if (res.ok) {
            showToast(res.savedNames.length ? `已自动保存：${res.savedNames.join("、")}` : "全部改动已保存");
            await loadGitStatus();
        }
    });

    window.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            if ($("view-posts").classList.contains("active")) saveCurrentPost();
            else if ($("view-content").classList.contains("active")) contentCenter.saveCurrentItem();
            else if ($("view-studio").classList.contains("active")) pageStudio.savePageConfig();
            else if ($("view-settings").classList.contains("active")) {
                if ($("settings-pane-about").classList.contains("active")) saveAboutOnly();
                else saveSettings();
            }
        }
    });

    // ---------------- 5. Git 状态与一键推送 ----------------
    async function loadGitStatus() {
        try {
            const data = await invoke("git_status");
            $("gitBranch").textContent = data.branch;
            $("gitRemote").textContent = data.remote || "未配置";
            if (data.remote) {
                const m = data.remote.match(/github\.com[:/]([^/]+\/[^/.]+)/i);
                if (m) currentActionsUrl = `https://github.com/${m[1]}/actions`;
            }
            $("gitChanges").innerHTML = data.changes.length
                ? data.changes.map((c) => `<div class="change-row">${escapeHtml(c)}</div>`).join("")
                : `<div class="change-row" style="color: var(--success);">工作区干净，暂无未提交改动</div>`;
            $("gitCommits").innerHTML = data.recentCommits
                .map((c) => `<div class="change-row">${escapeHtml(c)}</div>`)
                .join("");
            if (!$("commitMsgInput").value) {
                $("commitMsgInput").value = `docs: update blog (${todayStr()})`;
            }
        } catch (err) {
            showToast(`读取 Git 状态失败：${err}`);
        }
    }
    $("refreshGitBtn").addEventListener("click", loadGitStatus);

    $("runBuildBtn").addEventListener("click", async () => {
        $("runBuildBtn").disabled = true;
        const autoSave = await saveAllDirty();
        if (!autoSave.ok) {
            $("runBuildBtn").disabled = false;
            return;
        }
        const prefix = autoSave.savedNames.length ? `已自动保存：${autoSave.savedNames.join("、")}\n` : "";
        $("publishLog").textContent = `${prefix}正在运行 pnpm build，请稍候（约 15~30 秒）...`;
        try {
            const data = await invoke("run_build");
            $("publishLog").textContent = prefix + (data.ok ? "✅ 构建成功！\n\n" : "❌ 构建失败！\n\n") + (data.output || "");
            showToast(data.ok ? "本地构建通过" : "构建出错，请查看日志");
        } catch (err) {
            $("publishLog").textContent = `❌ 执行异常：${err}`;
            showToast("构建异常");
        } finally {
            $("runBuildBtn").disabled = false;
        }
    });

    $("publishNowBtn").addEventListener("click", async () => {
        $("publishNowBtn").disabled = true;
        const autoSave = await saveAllDirty();
        if (!autoSave.ok) {
            $("publishNowBtn").disabled = false;
            return;
        }
        await loadGitStatus();
        const prefix = autoSave.savedNames.length ? `推送前已自动保存：${autoSave.savedNames.join("、")}\n` : "";
        $("publishLog").textContent = `${prefix}正在执行构建与 Git 推送，请稍候...`;
        try {
            const data = await invoke("publish_blog", {
                message: $("commitMsgInput").value.trim(),
                skipBuild: $("skipBuildCheck").checked,
            });
            $("publishLog").textContent = prefix + (data.ok ? `✅ ${data.message}\n\n` : `❌ ${data.message}\n\n`) + (data.logs || "");
            showToast(data.ok ? "已完整推送上线！" : "推送失败，请查看日志");
            await loadGitStatus();
        } catch (err) {
            $("publishLog").textContent = `❌ 推送异常：${err}`;
            showToast("推送异常");
        } finally {
            $("publishNowBtn").disabled = false;
        }
    });

    // 初始化
    (async () => {
        await refreshWorkspace();
        await syncDevServerStatus();
        await loadSettings().catch(() => {});
        await loadPosts();
        if (postsCache.length > 0) {
            await openPost(postsCache[0].slug);
        } else {
            resetNewPost();
        }
        updateDirtyBadges();
    })();
})();
