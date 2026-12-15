(() => {
    const invoke = (cmd, args = {}) => window.__TAURI__.core.invoke(cmd, args);
    const $ = (id) => document.getElementById(id);

    let postsCache = [];
    let currentOriginalSlug = "";
    let previewTimer = null;
    let aboutPreviewTimer = null;
    let currentWorkspacePath = "";
    let currentSiteUrl = "https://yzsnow.github.io/";
    let currentActionsUrl = "https://github.com/yzsnow/yzsnow.github.io/actions";
    let devServerRunning = false;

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

    function assetUrl(url) {
        if (!url) return "";
        if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
        if (url.startsWith("/assets/")) return `http://twilight.localhost${url}`;
        if (url.startsWith("assets/")) return `http://twilight.localhost/${url}`;
        return url;
    }

    function rewritePreviewAssets(html) {
        return html.replace(/src=(["'])\/(assets\/[^"']+)\1/g, 'src=$1http://twilight.localhost/$2$1');
    }

    // 亮暗主题切换与持久化
    function applyTheme(theme) {
        const finalTheme = theme === "light" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", finalTheme);
        localStorage.setItem("twilight_studio_theme", finalTheme);
        $("themeToggleBtn").textContent = finalTheme === "light" ? "🌙 深色模式" : "☀️ 浅色模式";
    }
    applyTheme(localStorage.getItem("twilight_studio_theme") || "dark");
    $("themeToggleBtn").addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme");
        const next = cur === "light" ? "dark" : "light";
        applyTheme(next);
        showToast(next === "light" ? "☀️ 已切换至浅色模式" : "🌙 已切换至深色模式");
    });

    // 通用图片上传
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

    // ---------------- 初始化丝滑锚点同步滚动控制器（文章编辑器 + 关于页编辑器） ----------------
    const postSync = window.createMarkdownSyncController($("fBody"), $("mdPreview"));
    const aboutSync = window.createMarkdownSyncController($("sAboutMd"), $("aboutPreview"));

    $("togglePostSyncBtn").addEventListener("click", () => {
        const next = !postSync.isEnabled();
        postSync.setEnabled(next);
        $("togglePostSyncBtn").textContent = next ? "🔗 同步滚动：开" : "🔓 同步滚动：关";
        $("togglePostSyncBtn").classList.toggle("active", next);
    });

    // ---------------- 初始化「页面装修」模块 ----------------
    const pageStudio = window.initPageStudio({
        invoke,
        showToast,
        escapeHtml,
        assetUrl,
        uploadImageFile,
        syncDevServerStatus,
    });

    // 工作区加载与切换
    async function refreshWorkspace() {
        const info = await invoke("get_workspace");
        currentWorkspacePath = info.path;
        $("workspacePathLabel").textContent = info.path;
        $("workspacePathLabel").title = info.path;
        const pill = $("workspaceStatusPill");
        if (info.valid) {
            pill.textContent = "已连接";
            pill.classList.remove("invalid");
        } else {
            pill.textContent = "未检测到博客配置";
            pill.classList.add("invalid");
        }
    }

    $("pickWorkspaceBtn").addEventListener("click", async () => {
        try {
            const picked = await invoke("pick_workspace");
            if (picked) {
                await refreshWorkspace();
                await loadPosts();
                await pageStudio.loadPageConfig();
                if (postsCache.length > 0) await openPost(postsCache[0].slug);
                else resetNewPost();
                showToast("✅ 已切换博客仓库目录");
            }
        } catch (err) {
            showToast(`切换失败：${err}`);
        }
    });

    $("openWorkspaceDirBtn").addEventListener("click", async () => {
        if (currentWorkspacePath) {
            await invoke("open_external", { target: currentWorkspacePath });
        }
    });

    // 本地预览服务启停
    async function syncDevServerStatus() {
        const st = await invoke("get_dev_server_status");
        devServerRunning = st.running;
        const btn = $("toggleDevServerBtn");
        if (devServerRunning) {
            btn.textContent = "⏹ 停止本地预览";
            btn.classList.add("btn-success");
        } else {
            btn.textContent = "▶ 启动本地预览";
            btn.classList.remove("btn-success");
        }
    }

    $("toggleDevServerBtn").addEventListener("click", async () => {
        try {
            if (devServerRunning) {
                await invoke("stop_dev_server");
                showToast("已停止本地 Astro 预览服务");
            } else {
                await invoke("start_dev_server");
                showToast("🚀 正在启动本地预览 (http://127.0.0.1:4321)，约 3~5 秒后可打开");
            }
            await syncDevServerStatus();
        } catch (err) {
            showToast(`操作失败：${err}`);
        }
    });

    $("openLocalPreviewBtn").addEventListener("click", () => {
        invoke("open_external", { target: "http://127.0.0.1:4321/" });
    });
    $("openOnlineBlogBtn").addEventListener("click", () => {
        invoke("open_external", { target: currentSiteUrl });
    });
    $("openActionsBtn").addEventListener("click", () => {
        invoke("open_external", { target: currentActionsUrl });
    });

    // 顶部 Tab 切换
    function switchTab(name) {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
        document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
        if (name === "studio") pageStudio.loadPageConfig();
        if (name === "settings") loadSettings();
        if (name === "publish") loadGitStatus();
        if (name === "posts") {
            setTimeout(() => postSync.syncNow(true), 40);
        }
    }
    document.querySelectorAll(".tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    $("quickPublishTabBtn").addEventListener("click", () => switchTab("publish"));

    // ---------------- 文章写作台 ----------------
    function updateWordStats() {
        const text = $("fBody").value || "";
        const words = text.replace(/\s+/g, "").length;
        const mins = Math.max(1, Math.ceil(words / 350));
        $("editorStats").textContent = `${words} 字 · 约 ${mins} 分钟`;
    }

    $("toggleMetaBtn").addEventListener("click", () => {
        const sec = $("metaSection");
        const collapsed = sec.classList.toggle("collapsed");
        $("toggleMetaBtn").textContent = collapsed ? "⬇ 展开信息" : "⬆ 收起信息";
        setTimeout(() => postSync.syncNow(true), 40);
    });

    $("toggleFocusBtn").addEventListener("click", () => {
        const layout = $("postsLayout");
        const focused = layout.classList.toggle("focus-mode");
        $("toggleFocusBtn").textContent = focused ? "↙ 退出专注" : "⛶ 专注写作";
        setTimeout(() => postSync.syncNow(true), 40);
    });

    document.querySelectorAll("[data-view-mode]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.viewMode;
            const split = $("editorSplit");
            split.classList.remove("mode-edit", "mode-preview");
            if (mode === "edit") split.classList.add("mode-edit");
            if (mode === "preview") split.classList.add("mode-preview");
            document.querySelectorAll("[data-view-mode]").forEach((b) => b.classList.toggle("active", b === btn));
            if (mode === "split") setTimeout(() => postSync.syncNow(true), 40);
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
                updateWordStats();
                updatePreview(false);
            });
        });
    });

    $("fBody").addEventListener("keydown", (e) => {
        if (e.key === "Tab") {
            e.preventDefault();
            insertAtCursor($("fBody"), "    ", () => {
                updateWordStats();
                updatePreview(false);
            });
        }
    });

    async function loadPosts() {
        try {
            postsCache = await invoke("list_posts");
            renderPostList();
        } catch (err) {
            showToast(`加载文章列表失败：${err}`);
        }
    }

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
        $("postCountLabel").textContent = `共 ${postsCache.length} 篇文章`;
        $("postStatsLabel").textContent = draftCount ? `草稿 ${draftCount}` : "全部已发布";

        const container = $("postList");
        container.innerHTML = "";
        if (list.length === 0) {
            container.innerHTML = `<div style="padding: 20px; text-align: center; color: var(--text-muted); font-size: 13px;">暂无匹配文章</div>`;
            return;
        }
        for (const p of list) {
            const div = document.createElement("div");
            div.className = `post-item ${p.slug === currentOriginalSlug ? "active" : ""}`;
            div.innerHTML = `
                <div class="post-item-title">
                    <span>${escapeHtml(p.title)}</span>
                    ${p.pinned ? '<span class="badge badge-pin">置顶</span>' : ""}
                    ${p.draft ? '<span class="badge badge-draft">草稿</span>' : ""}
                </div>
                <div class="post-item-meta">
                    <span>${escapeHtml(p.category || "未分类")} · ${p.words}字</span>
                    <span>${escapeHtml(p.published)}</span>
                </div>
            `;
            div.addEventListener("click", () => openPost(p.slug));
            container.appendChild(div);
        }
    }

    async function openPost(slug) {
        try {
            const p = await invoke("get_post", { slug });
            currentOriginalSlug = p.slug;
            $("editorModeLabel").textContent = "编辑文章";
            $("currentSlugBadge").textContent = `src/content/posts/${p.slug}`;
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
            renderPostList();
            updateWordStats();
            await updatePreview(true);
        } catch (err) {
            showToast(`读取文章失败：${err}`);
        }
    }

    function resetNewPost() {
        currentOriginalSlug = "";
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
        renderPostList();
        updateWordStats();
        updatePreview(true);
    }

    async function updatePreview(immediate = true) {
        const markdown = $("fBody").value;
        try {
            const html = await invoke("render_markdown", { markdown, stripFrontmatter: false });
            postSync.applyPreviewHtml(html ? rewritePreviewAssets(html) : "", { immediate });
        } catch (err) {
            console.error(err);
        }
    }

    $("fBody").addEventListener("input", () => {
        postSync.markDirty();
        updateWordStats();
        clearTimeout(previewTimer);
        previewTimer = setTimeout(() => updatePreview(true), 120);
    });

    async function saveCurrentPost() {
        const title = $("fTitle").value.trim();
        if (!title) return showToast("请先填写文章标题");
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
            body: $("fBody").value,
        };
        try {
            const savedSlug = await invoke("save_post", { payload });
            currentOriginalSlug = savedSlug;
            $("fSlug").value = savedSlug;
            $("editorModeLabel").textContent = "编辑文章";
            $("currentSlugBadge").textContent = `src/content/posts/${savedSlug}`;
            $("deletePostBtn").style.display = "inline-flex";
            showToast("✅ 文章已保存！");
            await loadPosts();
        } catch (err) {
            showToast(`保存失败：${err}`);
        }
    }

    $("savePostBtn").addEventListener("click", saveCurrentPost);
    $("newPostBtn").addEventListener("click", resetNewPost);
    $("postSearchInput").addEventListener("input", renderPostList);

    $("deletePostBtn").addEventListener("click", async () => {
        if (!currentOriginalSlug) return;
        if (!confirm(`确定要删除文章 "${currentOriginalSlug}" 吗？此操作会直接删除本地文件。`)) return;
        try {
            await invoke("delete_post", { slug: currentOriginalSlug });
            showToast("🗑 文章已删除");
            resetNewPost();
            await loadPosts();
        } catch (err) {
            showToast(`删除失败：${err}`);
        }
    });

    $("importMdBtn").addEventListener("click", () => $("importMdInput").click());
    $("importMdInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const text = await file.text();
        resetNewPost();
        const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
        const baseName = file.name.replace(/\.(md|mdx|txt)$/i, "");
        $("fSlug").value = `${baseName}.md`;
        $("fTitle").value = baseName;
        if (match) {
            $("fBody").value = match[2];
            const titleM = match[1].match(/title:\s*["']?(.+?)["']?\s*$/m);
            if (titleM) $("fTitle").value = titleM[1];
            const descM = match[1].match(/description:\s*["']?(.+?)["']?\s*$/m);
            if (descM) $("fDesc").value = descM[1];
            const catM = match[1].match(/category:\s*["']?(.+?)["']?\s*$/m);
            if (catM) $("fCategory").value = catM[1];
        } else {
            $("fBody").value = text;
        }
        updateWordStats();
        updatePreview(true);
        showToast(`已导入 ${file.name}，检查无误后点击保存即可`);
        e.target.value = "";
    });

    $("uploadImgBtn").addEventListener("click", () => $("uploadImgInput").click());
    $("uploadImgInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const data = await uploadImageFile(file);
            insertAtCursor($("fBody"), `\n${data.markdown}\n`, () => {
                updateWordStats();
                updatePreview(true);
            });
            showToast("🖼 图片已上传并插入正文");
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
            showToast("🖼 封面图已上传并填入");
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
                            updateWordStats();
                            updatePreview(true);
                        });
                        showToast("🖼 剪贴板图片已自动上传并插入");
                    } catch (err) {
                        showToast(err.message);
                    }
                }
                break;
            }
        }
    });

    // ---------------- 站点配置 + 关于页实时预览 ----------------
    async function updateAboutPreview(immediate = true) {
        const markdown = $("sAboutMd").value || "";
        try {
            const html = await invoke("render_markdown", { markdown, stripFrontmatter: true });
            aboutSync.applyPreviewHtml(html ? rewritePreviewAssets(html) : "", { immediate });
        } catch (err) {
            console.error(err);
        }
    }

    $("sAboutMd").addEventListener("input", () => {
        aboutSync.markDirty();
        clearTimeout(aboutPreviewTimer);
        aboutPreviewTimer = setTimeout(() => updateAboutPreview(true), 120);
    });

    $("sAboutMd").addEventListener("keydown", (e) => {
        if (e.key === "Tab") {
            e.preventDefault();
            insertAtCursor($("sAboutMd"), "    ", () => updateAboutPreview(true));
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
                        insertAtCursor($("sAboutMd"), `\n${data.markdown}\n`, () => updateAboutPreview(true));
                        showToast("🖼 剪贴板图片已上传并插入关于页");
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
            applyMdAction($("sAboutMd"), btn.dataset.aboutMd, () => updateAboutPreview(true));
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
            if (mode === "split") setTimeout(() => aboutSync.syncNow(true), 40);
        });
    });

    $("aboutUploadImgBtn").addEventListener("click", () => $("aboutUploadImgInput").click());
    $("aboutUploadImgInput").addEventListener("change", async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
            const data = await uploadImageFile(file);
            insertAtCursor($("sAboutMd"), `\n${data.markdown}\n`, () => updateAboutPreview(true));
            showToast("🖼 图片已上传并插入关于页");
        } catch (err) {
            showToast(err.message);
        }
        e.target.value = "";
    });

    async function loadSettings() {
        try {
            const s = await invoke("get_settings");
            if (s.siteURL) currentSiteUrl = s.siteURL;
            $("sTitle").value = s.siteTitle;
            $("sSubtitle").value = s.siteSubtitle;
            $("sURL").value = s.siteURL;
            $("sHue").value = s.hue;
            $("sDefaultTheme").value = s.defaultTheme;
            $("sWallpaperMode").value = s.wallpaperMode;
            $("sProfileName").value = s.profileName;
            $("sProfileBio").value = s.profileBio;
            $("sAnnTitle").value = s.announcementTitle;
            $("sAnnContent").value = s.announcementContent;
            $("sStartDate").value = s.siteStartDate;
            $("sGiscusEnable").checked = s.giscusEnable;
            $("sGiscusRepo").value = s.giscusRepo;
            $("sGiscusRepoId").value = s.giscusRepoId;
            $("sGiscusCategory").value = s.giscusCategory;
            $("sGiscusCategoryId").value = s.giscusCategoryId;
            $("sAboutMd").value = s.aboutMarkdown;
            await updateAboutPreview(true);
        } catch (err) {
            showToast(`读取配置失败：${err}`);
        }
    }

    async function saveSettings() {
        const settings = {
            siteTitle: $("sTitle").value.trim(),
            siteSubtitle: $("sSubtitle").value.trim(),
            siteURL: $("sURL").value.trim(),
            hue: Number($("sHue").value) || 250,
            defaultTheme: $("sDefaultTheme").value,
            wallpaperMode: $("sWallpaperMode").value,
            profileName: $("sProfileName").value.trim(),
            profileBio: $("sProfileBio").value.trim(),
            announcementTitle: $("sAnnTitle").value.trim(),
            announcementContent: $("sAnnContent").value.trim(),
            siteStartDate: $("sStartDate").value,
            giscusEnable: $("sGiscusEnable").checked,
            giscusRepo: $("sGiscusRepo").value.trim(),
            giscusRepoId: $("sGiscusRepoId").value.trim(),
            giscusCategory: $("sGiscusCategory").value.trim(),
            giscusCategoryId: $("sGiscusCategoryId").value.trim(),
            aboutMarkdown: $("sAboutMd").value,
        };
        try {
            await invoke("save_settings", { settings });
            if (settings.siteURL) currentSiteUrl = settings.siteURL;
            showToast("✅ 站点配置与关于页已保存");
        } catch (err) {
            showToast(`保存失败：${err}`);
        }
    }
    $("saveSettingsBtn").addEventListener("click", saveSettings);
    $("saveAboutOnlyBtn").addEventListener("click", saveSettings);

    // Ctrl+S 快捷保存（适配文章台、页面装修、站点配置）
    window.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            if ($("view-posts").classList.contains("active")) saveCurrentPost();
            else if ($("view-studio").classList.contains("active")) pageStudio.savePageConfig();
            else if ($("view-settings").classList.contains("active")) saveSettings();
        }
    });

    // ---------------- Git 状态与一键推送 ----------------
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
        $("publishLog").textContent = "⏳ 正在运行 pnpm build，请稍候（约 15~30 秒）...";
        try {
            const data = await invoke("run_build");
            $("publishLog").textContent = (data.ok ? "✅ 构建成功！\n\n" : "❌ 构建失败！\n\n") + (data.output || "");
            showToast(data.ok ? "✅ 本地构建通过" : "❌ 构建出错，请查看日志");
        } catch (err) {
            $("publishLog").textContent = `❌ 执行异常：${err}`;
            showToast("❌ 构建异常");
        } finally {
            $("runBuildBtn").disabled = false;
        }
    });

    $("publishNowBtn").addEventListener("click", async () => {
        $("publishNowBtn").disabled = true;
        $("publishLog").textContent = "🚀 正在执行构建与 Git 推送，请稍候...";
        try {
            const data = await invoke("publish_blog", {
                message: $("commitMsgInput").value.trim(),
                skipBuild: $("skipBuildCheck").checked,
            });
            $("publishLog").textContent = (data.ok ? `✅ ${data.message}\n\n` : `❌ ${data.message}\n\n`) + (data.logs || "");
            showToast(data.ok ? "🚀 已推送上线！" : "❌ 推送失败，请查看日志");
            await loadGitStatus();
        } catch (err) {
            $("publishLog").textContent = `❌ 推送异常：${err}`;
            showToast("❌ 推送异常");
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
    })();
})();
