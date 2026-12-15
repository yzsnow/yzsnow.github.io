/**
 * 「📁 目录内容」简化可视化内容管理与上传中心
 * 去代码化设计：隐藏文件名与原始 JSON 到折叠高级区，自动生成文件名，
 * 友链支持一键抓取网站 Favicon、标签一键点选，技能/时间线支持可视化图标预设点选。
 */
window.initContentCenter = function initContentCenter(ctx) {
    const { invoke, showToast, escapeHtml, assetUrl, uploadImageFile, setDirty } = ctx;
    const $ = (id) => document.getElementById(id);

    const COLLECTIONS = {
        albums: { label: "📷 相册", dir: "src/content/albums", imgSubdir: "albums", nested: true },
        diary: { label: "📔 日记", dir: "src/content/diary", imgSubdir: "diary", nested: true },
        projects: { label: "🚀 项目展示", dir: "src/content/projects", imgSubdir: "projects", nested: true },
        skills: { label: "⚡ 技能展示", dir: "src/content/skills", imgSubdir: "skills", nested: false },
        timeline: { label: "🕒 时间线", dir: "src/content/timeline", imgSubdir: "timeline", nested: false },
        friends: { label: "🤝 友情链接", dir: "src/content/friends", imgSubdir: "friends", nested: false },
    };

    const SKILL_ICON_PRESETS = [
        { name: "Astro", icon: "logos:astro-icon", color: "#BC52EE", cat: "frontend" },
        { name: "TypeScript", icon: "logos:typescript-icon", color: "#3178C6", cat: "frontend" },
        { name: "JavaScript", icon: "logos:javascript", color: "#F7DF1E", cat: "frontend" },
        { name: "Python", icon: "logos:python", color: "#3776AB", cat: "ai" },
        { name: "C", icon: "logos:c", color: "#A8B9CC", cat: "engines" },
        { name: "C++", icon: "logos:c-plusplus", color: "#00599C", cat: "engines" },
        { name: "Rust", icon: "logos:rust", color: "#DEA584", cat: "backend" },
        { name: "React", icon: "logos:react", color: "#61DAFB", cat: "frontend" },
        { name: "Vue", icon: "logos:vue", color: "#42B883", cat: "frontend" },
        { name: "Svelte", icon: "logos:svelte-icon", color: "#FF3E00", cat: "frontend" },
        { name: "Tailwind", icon: "logos:tailwindcss-icon", color: "#06B6D4", cat: "frontend" },
        { name: "Node.js", icon: "logos:nodejs-icon", color: "#5FA04E", cat: "backend" },
        { name: "Go", icon: "logos:go", color: "#00ADD8", cat: "backend" },
        { name: "Java", icon: "logos:java", color: "#EA2D2E", cat: "backend" },
        { name: "MySQL", icon: "logos:mysql-icon", color: "#4479A1", cat: "database" },
        { name: "Git", icon: "logos:git-icon", color: "#F05032", cat: "tools" },
        { name: "Linux", icon: "logos:linux-tux", color: "#FCC624", cat: "tools" },
        { name: "Docker", icon: "logos:docker-icon", color: "#2496ED", cat: "tools" },
    ];

    const TIMELINE_ICON_PRESETS = [
        { label: "💻 开发/项目", icon: "material-symbols:code" },
        { label: "🏆 获奖/成就", icon: "material-symbols:trophy-outline" },
        { label: "🎓 校园/学历", icon: "material-symbols:school-outline" },
        { label: "💼 工作/实习", icon: "material-symbols:work-outline" },
        { label: "🚀 发布/上线", icon: "material-symbols:rocket-launch-outline" },
        { label: "💡 灵感/研究", icon: "material-symbols:lightbulb-outline" },
        { label: "⭐ 重要节点", icon: "material-symbols:star-outline" },
    ];

    const COLOR_SWATCHES = ["#7c8cff", "#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#f87171", "#a855f7"];
    const FRIEND_TAG_PRESETS = ["技术博客", "朋友", "开源项目", "工具站点", "设计师", "同校/同学", "生活随笔"];
    const PROJECT_STACK_PRESETS = ["Astro", "TypeScript", "Python", "C/C++", "Rust", "React", "Svelte", "Tailwind", "OpenCV", "嵌入式"];

    let activeType = "albums";
    let items = [];
    let currentOriginalId = null;
    let currentId = "";
    let currentData = {};
    let dirty = false;
    let userEditedFilename = false;

    function markDirty(val) {
        dirty = Boolean(val);
        setDirty("content", dirty);
    }

    function todayISO() {
        return new Date().toISOString();
    }

    function todayDate() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }

    function slugifyName(text, fallbackPrefix) {
        const clean = String(text || "")
            .toLowerCase()
            .replace(/^https?:\/\//, "")
            .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 32);
        return clean || `${fallbackPrefix}-${Date.now().toString().slice(-5)}`;
    }

    function autoSuggestFilename() {
        if (currentOriginalId || userEditedFilename) return;
        const d = currentData || {};
        if (activeType === "albums") {
            const s = slugifyName(d.title, "album");
            currentId = `${s}/album.json`;
        } else if (activeType === "diary") {
            const s = slugifyName(d.title, "note");
            currentId = `${todayDate()}-${s}.json`;
        } else if (activeType === "projects") {
            const s = slugifyName(d.title, "project");
            currentId = `${s}/intro.json`;
        } else if (activeType === "skills") {
            currentId = `${slugifyName(d.name, "skill")}.json`;
        } else if (activeType === "timeline") {
            currentId = `${slugifyName(d.title, "event")}.json`;
        } else if (activeType === "friends") {
            let hostPart = "";
            try {
                if (d.siteurl && d.siteurl.length > 8) {
                    hostPart = new URL(normalizeUrl(d.siteurl)).hostname.replace(/^www\./, "").split(".")[0];
                }
            } catch {}
            currentId = `${slugifyName(hostPart || d.title, "friend")}.json`;
        }
        $("ccFileIdInput").value = currentId;
    }

    function normalizeUrl(raw) {
        const s = String(raw || "").trim();
        if (!s) return "";
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s) || s.startsWith("/")) return s;
        return `https://${s}`;
    }

    function extractFaviconUrl(siteUrl) {
        const full = normalizeUrl(siteUrl);
        if (!full) return "";
        try {
            const u = new URL(full);
            return `https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(u.hostname)}`;
        } catch {
            return "";
        }
    }

    function resolveItemImageUrl(src) {
        if (!src) return "";
        if (/^https?:\/\//i.test(src) || src.startsWith("data:") || src.startsWith("/assets/") || src.startsWith("assets/")) {
            return assetUrl(src);
        }
        const cleanSrc = src.replace(/^\.\//, "");
        const dirPart = (currentOriginalId || currentId || "").includes("/")
            ? (currentOriginalId || currentId).replace(/\/[^/]+$/, "")
            : "";
        const rel = dirPart ? `${activeType}/${dirPart}/${cleanSrc}` : `${activeType}/${cleanSrc}`;
        return `http://twilight.localhost/__content__/${encodeURI(rel)}`;
    }

    function createDefaultData(type) {
        const ts = Date.now().toString().slice(-5);
        switch (type) {
            case "albums":
                return {
                    id: `album-${ts}/album.json`,
                    data: {
                        title: "新相册",
                        description: "记录一段美好瞬间",
                        cover: "",
                        date: todayISO(),
                        location: "",
                        tags: ["摄影"],
                        layout: "masonry",
                        columns: 3,
                        photos: [],
                        visible: true,
                    },
                };
            case "diary":
                return {
                    id: `${todayDate()}-${ts}.json`,
                    data: {
                        title: "今日随笔",
                        content: "写下此刻的心情或想法...",
                        date: todayISO(),
                        images: [],
                    },
                };
            case "projects":
                return {
                    id: `project-${ts}/intro.json`,
                    data: {
                        title: "新项目",
                        description: "一句话介绍这个项目的亮点与用途",
                        image: "",
                        category: "website",
                        techStack: ["Astro", "TypeScript"],
                        status: "completed",
                        liveDemo: "",
                        sourceCode: "",
                        startDate: todayDate(),
                        endDate: "",
                        featured: true,
                        tags: ["Personal Project"],
                    },
                };
            case "skills":
                return {
                    id: `skill-${ts}.json`,
                    data: {
                        name: "Python",
                        description: "简述掌握程度与使用场景",
                        icon: "logos:python",
                        category: "ai",
                        level: "intermediate",
                        experience: { years: 1, months: 0 },
                        projects: [],
                        color: "#3776AB",
                    },
                };
            case "timeline":
                return {
                    id: `milestone-${ts}.json`,
                    data: {
                        title: "新的里程碑",
                        description: "记录一次重要的学习、项目或竞赛经历",
                        type: "project",
                        startDate: todayDate(),
                        endDate: "",
                        location: "",
                        organization: "",
                        position: "",
                        skills: [],
                        achievements: [],
                        links: [],
                        icon: "material-symbols:code",
                        color: "#7c8cff",
                        featured: true,
                    },
                };
            case "friends":
                return {
                    id: `friend-${ts}.json`,
                    data: {
                        title: "",
                        imgurl: "",
                        desc: "",
                        siteurl: "",
                        tags: ["技术博客"],
                    },
                };
        }
    }

    document.querySelectorAll(".cc-type-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
            const nextType = btn.dataset.cctype;
            if (nextType === activeType) return;
            if (dirty) {
                const ok = await saveCurrentItem({ silent: false });
                if (!ok) return;
            }
            activeType = nextType;
            document.querySelectorAll(".cc-type-btn").forEach((b) =>
                b.classList.toggle("active", b === btn)
            );
            await loadType(activeType);
        });
    });

    async function loadType(type = activeType) {
        activeType = type;
        const meta = COLLECTIONS[type];
        $("ccTypeTitle").textContent = `${meta.label}管理`;
        $("ccTypePathHint").textContent = meta.dir;
        try {
            items = await invoke("list_content_collection", { collection: type });
            renderItemList();
            if (items.length > 0) openItem(items[0]);
            else startNewItem();
        } catch (err) {
            showToast(`加载${meta.label}失败：${err}`);
        }
    }

    function renderItemList() {
        const q = $("ccSearchInput").value.trim().toLowerCase();
        const filtered = items.filter((it) => {
            const title = String(it.data.title || it.data.name || it.id).toLowerCase();
            const desc = String(it.data.description || it.data.desc || it.data.content || "").toLowerCase();
            return !q || title.includes(q) || desc.includes(q) || it.id.toLowerCase().includes(q);
        });
        const hasCustomOrder = items.some((it) => typeof it.data.order === "number");
        $("ccCountLabel").textContent = `共 ${items.length} 条`;
        $("ccResetOrderBtn").style.display = hasCustomOrder ? "inline-flex" : "none";

        const listEl = $("ccItemList");
        listEl.innerHTML = "";
        if (!filtered.length) {
            listEl.innerHTML = `<div style="padding:18px; text-align:center; color:var(--text-muted); font-size:12.5px;">暂无内容，点击上方“+ 新建”添加</div>`;
            return;
        }
        const canReorder = !q && filtered.length > 1;
        filtered.forEach((it, idx) => {
            const title = it.data.title || it.data.name || it.id;
            const sub =
                it.data.date?.slice(0, 10) ||
                it.data.startDate ||
                it.data.category ||
                it.data.level ||
                (it.data.tags && it.data.tags[0]) ||
                "";
            const div = document.createElement("div");
            div.className = `post-item ${it.id === currentOriginalId ? "active" : ""}`;
            div.innerHTML = `
                <div class="post-item-row">
                    <div style="flex:1; min-width:0;">
                        <div class="post-item-title">
                            <span>${escapeHtml(title)}</span>
                            ${it.data.featured ? '<span class="badge badge-pin">精选</span>' : ""}
                            ${it.data.visible === false ? '<span class="badge badge-draft">隐藏</span>' : ""}
                            ${typeof it.data.order === "number" ? `<span class="badge badge-order">#${it.data.order}</span>` : ""}
                        </div>
                        <div class="post-item-meta">
                            <span>${escapeHtml(sub || "点击编辑")}</span>
                        </div>
                    </div>
                    ${canReorder ? `<div class="order-btns">
                        <button class="order-btn" data-dir="-1" title="上移" ${idx === 0 ? "disabled" : ""}>↑</button>
                        <button class="order-btn" data-dir="1" title="下移" ${idx === filtered.length - 1 ? "disabled" : ""}>↓</button>
                    </div>` : ""}
                </div>
            `;
            div.querySelectorAll(".order-btn").forEach((btn) => {
                btn.addEventListener("click", async (e) => {
                    e.stopPropagation();
                    const targetIdx = idx + Number(btn.dataset.dir);
                    if (targetIdx < 0 || targetIdx >= items.length) return;
                    if (dirty) await saveCurrentItem({ silent: true });
                    const reordered = [...items];
                    [reordered[idx], reordered[targetIdx]] = [reordered[targetIdx], reordered[idx]];
                    try {
                        await invoke("reorder_content_collection", {
                            collection: activeType,
                            ids: reordered.map((x) => x.id),
                            reset: false,
                        });
                        items = await invoke("list_content_collection", { collection: activeType });
                        if (currentOriginalId) {
                            const updated = items.find((x) => x.id === currentOriginalId);
                            if (updated && typeof updated.data.order === "number") {
                                currentData.order = updated.data.order;
                                $("ccRawJson").value = JSON.stringify(currentData, null, 2);
                            }
                        }
                        renderItemList();
                        showToast(`✅ 已更新${COLLECTIONS[activeType].label}显示顺序`);
                    } catch (err) {
                        showToast(`调整顺序失败：${err}`);
                    }
                });
            });
            div.addEventListener("click", async () => {
                if (dirty && currentOriginalId !== it.id) {
                    await saveCurrentItem({ silent: true });
                }
                openItem(it);
            });
            listEl.appendChild(div);
        });
    }

    $("ccResetOrderBtn").addEventListener("click", async () => {
        try {
            await invoke("reorder_content_collection", {
                collection: activeType,
                ids: items.map((x) => x.id),
                reset: true,
            });
            delete currentData.order;
            items = await invoke("list_content_collection", { collection: activeType });
            $("ccRawJson").value = JSON.stringify(currentData, null, 2);
            renderItemList();
            showToast(`✅ 已恢复${COLLECTIONS[activeType].label}默认排序`);
        } catch (err) {
            showToast(`重置失败：${err}`);
        }
    });

    $("ccSearchInput").addEventListener("input", renderItemList);

    function openItem(it) {
        currentOriginalId = it.id;
        currentId = it.id;
        userEditedFilename = true;
        currentData = JSON.parse(JSON.stringify(it.data || {}));
        markDirty(false);
        $("ccModeLabel").textContent = `编辑 · ${COLLECTIONS[activeType].label}`;
        $("ccDeleteBtn").style.display = "inline-flex";
        $("ccFileIdInput").value = currentId;
        renderItemList();
        renderVisualForm();
        renderLivePreview();
    }

    function startNewItem() {
        const def = createDefaultData(activeType);
        currentOriginalId = null;
        currentId = def.id;
        userEditedFilename = false;
        currentData = def.data;
        markDirty(true);
        $("ccModeLabel").textContent = `新建 · ${COLLECTIONS[activeType].label}`;
        $("ccDeleteBtn").style.display = "none";
        $("ccFileIdInput").value = currentId;
        renderItemList();
        renderVisualForm();
        renderLivePreview();
    }

    $("ccNewBtn").addEventListener("click", async () => {
        if (dirty && currentOriginalId) {
            await saveCurrentItem({ silent: true });
        }
        startNewItem();
    });

    $("ccFileIdInput").addEventListener("input", (e) => {
        userEditedFilename = true;
        currentId = e.target.value.trim();
        markDirty(true);
    });

    function parseTagsInput(str) {
        return String(str || "")
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean);
    }

    function renderToggleChips(container, presets, currentArr, onToggle) {
        container.innerHTML = "";
        presets.forEach((tag) => {
            const active = currentArr.includes(tag);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `chip-pick-btn ${active ? "active" : ""}`;
            btn.textContent = active ? `✓ ${tag}` : `+ ${tag}`;
            btn.addEventListener("click", () => onToggle(tag));
            container.appendChild(btn);
        });
    }

    function renderColorSwatches(container, currentColor, onPick) {
        container.innerHTML = "";
        COLOR_SWATCHES.forEach((hex) => {
            const dot = document.createElement("button");
            dot.type = "button";
            dot.className = `color-dot-btn ${String(currentColor || "").toLowerCase() === hex.toLowerCase() ? "active" : ""}`;
            dot.style.background = hex;
            dot.title = hex;
            dot.addEventListener("click", () => onPick(hex));
            container.appendChild(dot);
        });
    }

    function renderVisualForm() {
        const container = $("ccFormContainer");
        container.innerHTML = "";
        const d = currentData;

        const onDataChange = () => {
            autoSuggestFilename();
            markDirty(true);
            $("ccRawJson").value = JSON.stringify(currentData, null, 2);
            renderLivePreview();
        };

        if (activeType === "albums") {
            const photos = Array.isArray(d.photos) ? d.photos : (d.photos = []);
            const coverSrc = resolveItemImageUrl(d.cover || "");
            container.innerHTML = `
                <div class="grid-2">
                    <div class="field"><label>相册名称</label><input type="text" id="ccA_title" value="${escapeHtml(d.title || "")}" placeholder="例如：哈尔滨冬日雪景" /></div>
                    <div class="field"><label>拍摄地点</label><input type="text" id="ccA_loc" value="${escapeHtml(d.location || "")}" placeholder="例如：哈尔滨 / 实验室" /></div>
                    <div class="field"><label>日期</label><input type="date" id="ccA_date" value="${escapeHtml(String(d.date || "").slice(0, 10))}" /></div>
                    <div class="field"><label>标签（逗号分隔）</label><input type="text" id="ccA_tags" value="${escapeHtml((d.tags || []).join(", "))}" /></div>
                    <div class="field">
                        <label>展示布局</label>
                        <select id="ccA_layout">
                            <option value="masonry" ${d.layout === "masonry" ? "selected" : ""}>瀑布流（推荐）</option>
                            <option value="grid" ${d.layout === "grid" ? "selected" : ""}>规整网格</option>
                            <option value="list" ${d.layout === "list" ? "selected" : ""}>单列大图</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>每行列数</label>
                        <select id="ccA_cols">
                            <option value="2" ${Number(d.columns) === 2 ? "selected" : ""}>2 列</option>
                            <option value="3" ${Number(d.columns || 3) === 3 ? "selected" : ""}>3 列（推荐）</option>
                            <option value="4" ${Number(d.columns) === 4 ? "selected" : ""}>4 列</option>
                        </select>
                    </div>
                </div>
                <div class="field"><label>相册简介</label><textarea id="ccA_desc" rows="2">${escapeHtml(d.description || "")}</textarea></div>
                <div class="checkbox-row">
                    <label><input type="checkbox" id="ccA_vis" ${d.visible !== false ? "checked" : ""} /> 在相册页公开显示</label>
                </div>
                <div class="ctrl-group">
                    <div class="ctrl-group-title">
                        <span>相册封面图</span>
                        <button class="btn btn-xs btn-primary" id="ccA_uploadCover" type="button">🖼 上传封面</button>
                        <input type="file" id="ccA_coverFile" accept="image/*" style="display:none;" />
                    </div>
                    <div class="media-item">
                        <img class="media-thumb" id="ccA_coverThumb" src="${escapeHtml(coverSrc)}" onerror="this.style.opacity=0.2" />
                        <input type="text" id="ccA_cover" value="${escapeHtml(d.cover || "")}" placeholder="点击右上角上传，或粘贴图片网址" style="flex:1;" />
                    </div>
                </div>
                <div class="ctrl-group">
                    <div class="ctrl-group-title">
                        <span>相册照片（共 ${photos.length} 张）</span>
                        <button class="btn btn-xs btn-primary" id="ccA_uploadPhotos" type="button">+ 批量选择照片上传</button>
                        <input type="file" id="ccA_photosFile" accept="image/*" multiple style="display:none;" />
                    </div>
                    <div class="media-list" id="ccA_photoList"></div>
                </div>
            `;

            $("ccA_title").addEventListener("input", (e) => { d.title = e.target.value; onDataChange(); });
            $("ccA_loc").addEventListener("input", (e) => { d.location = e.target.value; onDataChange(); });
            $("ccA_date").addEventListener("change", (e) => { d.date = e.target.value ? `${e.target.value}T00:00:00.000Z` : todayISO(); onDataChange(); });
            $("ccA_tags").addEventListener("input", (e) => { d.tags = parseTagsInput(e.target.value); onDataChange(); });
            $("ccA_layout").addEventListener("change", (e) => { d.layout = e.target.value; onDataChange(); });
            $("ccA_cols").addEventListener("change", (e) => { d.columns = Number(e.target.value) || 3; onDataChange(); });
            $("ccA_desc").addEventListener("input", (e) => { d.description = e.target.value; onDataChange(); });
            $("ccA_vis").addEventListener("change", (e) => { d.visible = e.target.checked; onDataChange(); });
            $("ccA_cover").addEventListener("input", (e) => {
                d.cover = e.target.value.trim();
                $("ccA_coverThumb").src = resolveItemImageUrl(d.cover);
                onDataChange();
            });
            $("ccA_uploadCover").addEventListener("click", () => $("ccA_coverFile").click());
            $("ccA_coverFile").addEventListener("change", async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                try {
                    const res = await uploadImageFile(file, "albums");
                    d.cover = res.url;
                    $("ccA_cover").value = res.url;
                    $("ccA_coverThumb").src = resolveItemImageUrl(res.url);
                    onDataChange();
                    showToast("🖼 相册封面已上传");
                } catch (err) { showToast(err.message); }
                e.target.value = "";
            });

            const renderPhotos = () => {
                const box = $("ccA_photoList");
                box.innerHTML = "";
                if (!photos.length) {
                    box.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:10px; text-align:center;">还没有照片，点击右上角「+ 批量选择照片上传」即可</div>`;
                    return;
                }
                photos.forEach((p, idx) => {
                    const row = document.createElement("div");
                    row.className = "repeater-item";
                    row.innerHTML = `
                        <div class="repeater-row">
                            <img class="media-thumb" src="${escapeHtml(resolveItemImageUrl(p.src || ""))}" onerror="this.style.opacity=0.2" />
                            <input type="text" data-k="title" value="${escapeHtml(p.title || "")}" placeholder="照片标题" style="flex:1;" />
                            <button class="btn btn-xs" data-act="cover" type="button">设为封面</button>
                            <button class="btn btn-xs" data-act="up" type="button">↑</button>
                            <button class="btn btn-xs" data-act="down" type="button">↓</button>
                            <button class="btn btn-xs btn-danger" data-act="del" type="button">删</button>
                        </div>
                        <input type="text" data-k="description" value="${escapeHtml(p.description || "")}" placeholder="照片描述（可选）" />
                    `;
                    row.querySelectorAll("input").forEach((inp) => {
                        inp.addEventListener("input", () => {
                            photos[idx][inp.dataset.k] = inp.value;
                            if (inp.dataset.k === "title") photos[idx].alt = inp.value || "photo";
                            onDataChange();
                        });
                    });
                    row.querySelector('[data-act="cover"]').addEventListener("click", () => {
                        d.cover = photos[idx].src;
                        $("ccA_cover").value = d.cover;
                        $("ccA_coverThumb").src = resolveItemImageUrl(d.cover);
                        onDataChange();
                        showToast("✅ 已设为相册封面");
                    });
                    row.querySelector('[data-act="up"]').addEventListener("click", () => {
                        if (idx > 0) { [photos[idx - 1], photos[idx]] = [photos[idx], photos[idx - 1]]; renderPhotos(); onDataChange(); }
                    });
                    row.querySelector('[data-act="down"]').addEventListener("click", () => {
                        if (idx < photos.length - 1) { [photos[idx + 1], photos[idx]] = [photos[idx], photos[idx + 1]]; renderPhotos(); onDataChange(); }
                    });
                    row.querySelector('[data-act="del"]').addEventListener("click", () => {
                        photos.splice(idx, 1); renderPhotos(); onDataChange();
                    });
                    box.appendChild(row);
                });
            };
            renderPhotos();

            $("ccA_uploadPhotos").addEventListener("click", () => $("ccA_photosFile").click());
            $("ccA_photosFile").addEventListener("change", async (e) => {
                const files = Array.from(e.target.files || []);
                let okCount = 0;
                for (const file of files) {
                    try {
                        const res = await uploadImageFile(file, "albums");
                        const title = file.name.replace(/\.[^.]+$/, "");
                        photos.push({ src: res.url, alt: title, title, description: "", tags: [] });
                        if (!d.cover) d.cover = res.url;
                        okCount++;
                    } catch (err) { showToast(`上传 ${file.name} 失败：${err.message}`); }
                }
                if (okCount > 0) {
                    renderVisualForm();
                    onDataChange();
                    showToast(`🖼 已上传 ${okCount} 张照片`);
                }
                e.target.value = "";
            });
        } else if (activeType === "diary") {
            const imgs = Array.isArray(d.images) ? d.images : (d.images = []);
            const dtLocal = d.date ? String(d.date).slice(0, 16) : todayISO().slice(0, 16);
            container.innerHTML = `
                <div class="grid-2">
                    <div class="field"><label>标题（可不填）</label><input type="text" id="ccD_title" value="${escapeHtml(d.title || "")}" placeholder="例如：今日碎碎念" /></div>
                    <div class="field"><label>记录时间</label><input type="datetime-local" id="ccD_date" value="${escapeHtml(dtLocal)}" /></div>
                </div>
                <div class="field"><label>日记内容</label><textarea id="ccD_content" rows="6" placeholder="记录今天发生的事...">${escapeHtml(d.content || "")}</textarea></div>
                <div class="ctrl-group">
                    <div class="ctrl-group-title">
                        <span>配图（共 ${imgs.length} 张）</span>
                        <button class="btn btn-xs btn-primary" id="ccD_uploadImgs" type="button">+ 选择图片上传</button>
                        <input type="file" id="ccD_imgsFile" accept="image/*" multiple style="display:none;" />
                    </div>
                    <div class="media-list" id="ccD_imgList"></div>
                </div>
            `;
            $("ccD_title").addEventListener("input", (e) => { d.title = e.target.value; onDataChange(); });
            $("ccD_date").addEventListener("change", (e) => {
                d.date = e.target.value ? new Date(e.target.value).toISOString() : todayISO();
                onDataChange();
            });
            $("ccD_content").addEventListener("input", (e) => { d.content = e.target.value; onDataChange(); });

            const renderDiaryImgs = () => {
                const box = $("ccD_imgList");
                box.innerHTML = "";
                if (!imgs.length) {
                    box.innerHTML = `<div style="font-size:12px; color:var(--text-muted); padding:6px; text-align:center;">暂无配图</div>`;
                    return;
                }
                imgs.forEach((url, idx) => {
                    const row = document.createElement("div");
                    row.className = "media-item";
                    row.innerHTML = `
                        <img class="media-thumb" src="${escapeHtml(resolveItemImageUrl(url))}" onerror="this.style.opacity=0.2" />
                        <span style="flex:1; font-size:12px; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(url)}</span>
                        <button class="btn btn-xs btn-danger" type="button">删除</button>
                    `;
                    row.querySelector("button").addEventListener("click", () => {
                        imgs.splice(idx, 1); renderDiaryImgs(); onDataChange();
                    });
                    box.appendChild(row);
                });
            };
            renderDiaryImgs();

            $("ccD_uploadImgs").addEventListener("click", () => $("ccD_imgsFile").click());
            $("ccD_imgsFile").addEventListener("change", async (e) => {
                const files = Array.from(e.target.files || []);
                let ok = 0;
                for (const file of files) {
                    try {
                        const res = await uploadImageFile(file, "diary");
                        imgs.push(res.url);
                        ok++;
                    } catch (err) { showToast(err.message); }
                }
                if (ok > 0) { renderVisualForm(); onDataChange(); showToast(`🖼 已上传 ${ok} 张配图`); }
                e.target.value = "";
            });
        } else if (activeType === "projects") {
            const coverSrc = resolveItemImageUrl(d.image || "");
            container.innerHTML = `
                <div class="grid-2">
                    <div class="field"><label>项目名称</label><input type="text" id="ccP_title" value="${escapeHtml(d.title || "")}" /></div>
                    <div class="field">
                        <label>项目类型</label>
                        <select id="ccP_cat">
                            <option value="website" ${d.category === "website" ? "selected" : ""}>网站项目</option>
                            <option value="software" ${d.category === "software" ? "selected" : ""}>桌面 / 嵌入式软件</option>
                            <option value="ai" ${d.category === "ai" ? "selected" : ""}>AI / 视觉算法</option>
                            <option value="library" ${d.category === "library" ? "selected" : ""}>开源工具库</option>
                            <option value="game" ${d.category === "game" ? "selected" : ""}>游戏</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>当前状态</label>
                        <select id="ccP_status">
                            <option value="completed" ${d.status === "completed" ? "selected" : ""}>已完成</option>
                            <option value="in-progress" ${d.status === "in-progress" ? "selected" : ""}>进行中</option>
                            <option value="planned" ${d.status === "planned" ? "selected" : ""}>计划中</option>
                        </select>
                    </div>
                    <div class="field"><label>开始日期</label><input type="date" id="ccP_start" value="${escapeHtml(d.startDate || "")}" /></div>
                    <div class="field"><label>源码地址（GitHub 等）</label><input type="text" id="ccP_src" value="${escapeHtml(d.sourceCode || d.sourceUrl || "")}" placeholder="https://github.com/..." /></div>
                    <div class="field"><label>在线体验地址（可选）</label><input type="text" id="ccP_demo" value="${escapeHtml(d.liveDemo || d.demoUrl || "")}" placeholder="https://..." /></div>
                </div>
                <div class="field">
                    <label>所用技术（点选或手动输入）</label>
                    <input type="text" id="ccP_stack" value="${escapeHtml((d.techStack || []).join(", "))}" />
                    <div class="chip-list" id="ccP_stackChips" style="margin-top:4px;"></div>
                </div>
                <div class="field"><label>项目介绍</label><textarea id="ccP_desc" rows="3">${escapeHtml(d.description || "")}</textarea></div>
                <div class="checkbox-row">
                    <label><input type="checkbox" id="ccP_feat" ${d.featured ? "checked" : ""} /> 置顶为精选项目</label>
                </div>
                <div class="ctrl-group">
                    <div class="ctrl-group-title">
                        <span>项目展示封面</span>
                        <button class="btn btn-xs btn-primary" id="ccP_uploadImg" type="button">🖼 上传封面</button>
                        <input type="file" id="ccP_imgFile" accept="image/*" style="display:none;" />
                    </div>
                    <div class="media-item">
                        <img class="media-thumb" id="ccP_thumb" src="${escapeHtml(coverSrc)}" onerror="this.style.opacity=0.2" />
                        <input type="text" id="ccP_img" value="${escapeHtml(d.image || "")}" placeholder="点击右上角上传图片" style="flex:1;" />
                    </div>
                </div>
            `;
            const refreshStackChips = () => {
                renderToggleChips($("ccP_stackChips"), PROJECT_STACK_PRESETS, d.techStack || [], (tag) => {
                    const arr = Array.isArray(d.techStack) ? [...d.techStack] : [];
                    const i = arr.indexOf(tag);
                    if (i >= 0) arr.splice(i, 1); else arr.push(tag);
                    d.techStack = arr;
                    $("ccP_stack").value = arr.join(", ");
                    refreshStackChips();
                    onDataChange();
                });
            };
            refreshStackChips();

            $("ccP_title").addEventListener("input", (e) => { d.title = e.target.value; onDataChange(); });
            $("ccP_cat").addEventListener("change", (e) => { d.category = e.target.value; onDataChange(); });
            $("ccP_status").addEventListener("change", (e) => { d.status = e.target.value; onDataChange(); });
            $("ccP_stack").addEventListener("input", (e) => { d.techStack = parseTagsInput(e.target.value); refreshStackChips(); onDataChange(); });
            $("ccP_start").addEventListener("change", (e) => { d.startDate = e.target.value; onDataChange(); });
            $("ccP_src").addEventListener("input", (e) => { d.sourceCode = e.target.value.trim(); onDataChange(); });
            $("ccP_demo").addEventListener("input", (e) => { d.liveDemo = e.target.value.trim(); onDataChange(); });
            $("ccP_desc").addEventListener("input", (e) => { d.description = e.target.value; onDataChange(); });
            $("ccP_feat").addEventListener("change", (e) => { d.featured = e.target.checked; onDataChange(); });
            $("ccP_img").addEventListener("input", (e) => {
                d.image = e.target.value.trim();
                $("ccP_thumb").src = resolveItemImageUrl(d.image);
                onDataChange();
            });
            $("ccP_uploadImg").addEventListener("click", () => $("ccP_imgFile").click());
            $("ccP_imgFile").addEventListener("change", async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                try {
                    const res = await uploadImageFile(file, "projects");
                    d.image = res.url;
                    $("ccP_img").value = res.url;
                    $("ccP_thumb").src = resolveItemImageUrl(res.url);
                    onDataChange();
                    showToast("🖼 项目封面已上传");
                } catch (err) { showToast(err.message); }
                e.target.value = "";
            });
        } else if (activeType === "skills") {
            const exp = d.experience || (d.experience = { years: 1, months: 0 });
            container.innerHTML = `
                <div class="ctrl-group">
                    <div class="ctrl-group-title">⚡ 一键选择常用技术（自动配置图标与配色）</div>
                    <div class="chip-list" id="ccS_iconPresets"></div>
                </div>
                <div class="grid-2">
                    <div class="field"><label>技能名称</label><input type="text" id="ccS_name" value="${escapeHtml(d.name || "")}" /></div>
                    <div class="field">
                        <label>所属方向</label>
                        <select id="ccS_cat">
                            <option value="frontend" ${d.category === "frontend" ? "selected" : ""}>前端开发</option>
                            <option value="backend" ${d.category === "backend" ? "selected" : ""}>后端开发</option>
                            <option value="ai" ${d.category === "ai" ? "selected" : ""}>人工智能 / 视觉</option>
                            <option value="engines" ${d.category === "engines" ? "selected" : ""}>嵌入式 / 底层引擎</option>
                            <option value="client" ${d.category === "client" ? "selected" : ""}>客户端开发</option>
                            <option value="database" ${d.category === "database" ? "selected" : ""}>数据库</option>
                            <option value="tools" ${d.category === "tools" ? "selected" : ""}>开发工具</option>
                            <option value="others" ${d.category === "others" ? "selected" : ""}>其他</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>掌握程度</label>
                        <select id="ccS_lvl">
                            <option value="beginner" ${d.level === "beginner" ? "selected" : ""}>入门了解</option>
                            <option value="intermediate" ${d.level === "intermediate" ? "selected" : ""}>熟练使用</option>
                            <option value="advanced" ${d.level === "advanced" ? "selected" : ""}>深入精通</option>
                            <option value="expert" ${d.level === "expert" ? "selected" : ""}>专家级</option>
                        </select>
                    </div>
                    <div class="field">
                        <label>使用时长</label>
                        <div class="input-group">
                            <input type="number" min="0" id="ccS_years" value="${Number(exp.years || 0)}" style="width:70px;" />
                            <span style="font-size:12px; color:var(--text-muted);">年</span>
                            <input type="number" min="0" max="11" id="ccS_months" value="${Number(exp.months || 0)}" style="width:70px;" />
                            <span style="font-size:12px; color:var(--text-muted);">个月</span>
                        </div>
                    </div>
                </div>
                <div class="field">
                    <label>卡片主题色</label>
                    <div class="input-group">
                        <div class="chip-list" id="ccS_swatches"></div>
                        <input type="color" id="ccS_colorPick" value="${escapeHtml(d.color || "#7c8cff")}" style="width:36px; height:28px; padding:1px;" />
                    </div>
                </div>
                <div class="field"><label>技能简介</label><textarea id="ccS_desc" rows="2">${escapeHtml(d.description || "")}</textarea></div>
                <div class="field"><label>图标标识（点选上方技术自动填入，一般无需手改）</label><input type="text" id="ccS_icon" value="${escapeHtml(d.icon || "")}" /></div>
            `;
            const presetsEl = $("ccS_iconPresets");
            SKILL_ICON_PRESETS.forEach((p) => {
                const b = document.createElement("button");
                b.type = "button";
                b.className = `chip-pick-btn ${d.icon === p.icon ? "active" : ""}`;
                b.textContent = p.name;
                b.addEventListener("click", () => {
                    d.icon = p.icon;
                    d.color = p.color;
                    d.category = p.cat;
                    d.name = p.name;
                    renderVisualForm();
                    onDataChange();
                });
                presetsEl.appendChild(b);
            });
            const refreshSkillSwatches = () => {
                renderColorSwatches($("ccS_swatches"), d.color, (hex) => {
                    d.color = hex;
                    $("ccS_colorPick").value = hex;
                    refreshSkillSwatches();
                    onDataChange();
                });
            };
            refreshSkillSwatches();
            $("ccS_name").addEventListener("input", (e) => { d.name = e.target.value; onDataChange(); });
            $("ccS_cat").addEventListener("change", (e) => { d.category = e.target.value; onDataChange(); });
            $("ccS_lvl").addEventListener("change", (e) => { d.level = e.target.value; onDataChange(); });
            $("ccS_colorPick").addEventListener("input", (e) => { d.color = e.target.value; onDataChange(); });
            $("ccS_years").addEventListener("input", (e) => { exp.years = Number(e.target.value) || 0; onDataChange(); });
            $("ccS_months").addEventListener("input", (e) => { exp.months = Number(e.target.value) || 0; onDataChange(); });
            $("ccS_icon").addEventListener("input", (e) => { d.icon = e.target.value.trim(); onDataChange(); });
            $("ccS_desc").addEventListener("input", (e) => { d.description = e.target.value; onDataChange(); });
        } else if (activeType === "timeline") {
            container.innerHTML = `
                <div class="grid-2">
                    <div class="field"><label>事件标题</label><input type="text" id="ccT_title" value="${escapeHtml(d.title || "")}" placeholder="例如：获得 2026 全国电赛省一等奖" /></div>
                    <div class="field">
                        <label>事件类型</label>
                        <select id="ccT_type">
                            <option value="project" ${d.type === "project" ? "selected" : ""}>项目实践</option>
                            <option value="achievement" ${d.type === "achievement" ? "selected" : ""}>竞赛 / 荣誉成就</option>
                            <option value="education" ${d.type === "education" ? "selected" : ""}>校园 / 教育经历</option>
                            <option value="work" ${d.type === "work" ? "selected" : ""}>工作 / 实习经历</option>
                        </select>
                    </div>
                    <div class="field"><label>开始日期</label><input type="date" id="ccT_start" value="${escapeHtml(d.startDate || "")}" /></div>
                    <div class="field"><label>结束日期（不填则显示“至今”）</label><input type="date" id="ccT_end" value="${escapeHtml(d.endDate || "")}" /></div>
                    <div class="field"><label>学校 / 单位（可选）</label><input type="text" id="ccT_org" value="${escapeHtml(d.organization || "")}" /></div>
                    <div class="field"><label>地点（可选）</label><input type="text" id="ccT_loc" value="${escapeHtml(d.location || "")}" /></div>
                </div>
                <div class="field">
                    <label>选择节点图标（点击即用）</label>
                    <div class="chip-list" id="ccT_iconChips"></div>
                </div>
                <div class="field">
                    <label>节点主题色</label>
                    <div class="input-group">
                        <div class="chip-list" id="ccT_swatches"></div>
                        <input type="color" id="ccT_colorPick" value="${escapeHtml(d.color || "#7c8cff")}" style="width:36px; height:28px; padding:1px;" />
                    </div>
                </div>
                <div class="field"><label>经历描述</label><textarea id="ccT_desc" rows="3">${escapeHtml(d.description || "")}</textarea></div>
                <div class="field"><label>关键成果 / 亮点（每行一条，可选）</label><textarea id="ccT_ach" rows="2">${escapeHtml((d.achievements || []).join("\n"))}</textarea></div>
                <div class="checkbox-row">
                    <label><input type="checkbox" id="ccT_feat" ${d.featured ? "checked" : ""} /> 高亮为精选节点</label>
                </div>
            `;
            const renderTlIcons = () => {
                const box = $("ccT_iconChips");
                box.innerHTML = "";
                TIMELINE_ICON_PRESETS.forEach((p) => {
                    const b = document.createElement("button");
                    b.type = "button";
                    b.className = `chip-pick-btn ${d.icon === p.icon ? "active" : ""}`;
                    b.textContent = p.label;
                    b.addEventListener("click", () => {
                        d.icon = p.icon;
                        renderTlIcons();
                        onDataChange();
                    });
                    box.appendChild(b);
                });
            };
            renderTlIcons();
            const refreshTlSwatches = () => {
                renderColorSwatches($("ccT_swatches"), d.color, (hex) => {
                    d.color = hex;
                    $("ccT_colorPick").value = hex;
                    refreshTlSwatches();
                    onDataChange();
                });
            };
            refreshTlSwatches();

            $("ccT_title").addEventListener("input", (e) => { d.title = e.target.value; onDataChange(); });
            $("ccT_type").addEventListener("change", (e) => { d.type = e.target.value; onDataChange(); });
            $("ccT_start").addEventListener("change", (e) => { d.startDate = e.target.value; onDataChange(); });
            $("ccT_end").addEventListener("change", (e) => { d.endDate = e.target.value; onDataChange(); });
            $("ccT_org").addEventListener("input", (e) => { d.organization = e.target.value; onDataChange(); });
            $("ccT_loc").addEventListener("input", (e) => { d.location = e.target.value; onDataChange(); });
            $("ccT_colorPick").addEventListener("input", (e) => { d.color = e.target.value; refreshTlSwatches(); onDataChange(); });
            $("ccT_desc").addEventListener("input", (e) => { d.description = e.target.value; onDataChange(); });
            $("ccT_ach").addEventListener("input", (e) => { d.achievements = e.target.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean); onDataChange(); });
            $("ccT_feat").addEventListener("change", (e) => { d.featured = e.target.checked; onDataChange(); });
        } else if (activeType === "friends") {
            container.innerHTML = `
                <div class="ctrl-group">
                    <div class="ctrl-group-title">🤝 极简友链录入（填网址即可一键获取网站图标）</div>
                    <div class="field">
                        <label>好友网站地址</label>
                        <div class="input-group">
                            <input type="text" id="ccF_url" value="${escapeHtml(d.siteurl || "")}" placeholder="直接粘贴网址，如 example.com 或 https://..." />
                            <button class="btn btn-sm btn-primary" id="ccF_autoIcon" type="button">✨ 自动获取图标</button>
                        </div>
                    </div>
                    <div class="field">
                        <label>站点名称</label>
                        <input type="text" id="ccF_title" value="${escapeHtml(d.title || "")}" placeholder="例如：张三的博客" />
                    </div>
                    <div class="field">
                        <label>一句话介绍</label>
                        <input type="text" id="ccF_desc" value="${escapeHtml(d.desc || "")}" placeholder="例如：分享前端、嵌入式与生活随笔" />
                    </div>
                </div>

                <div class="ctrl-group">
                    <div class="ctrl-group-title">
                        <span>友链头像 / 网站图标</span>
                        <button class="btn btn-xs" id="ccF_uploadImg" type="button">🖼 上传本地图片</button>
                        <input type="file" id="ccF_imgFile" accept="image/*" style="display:none;" />
                    </div>
                    <div class="media-item">
                        <img class="avatar-thumb" id="ccF_thumb" style="width:42px;height:42px;" src="${escapeHtml(resolveItemImageUrl(d.imgurl || ""))}" onerror="this.style.opacity=0.2" />
                        <input type="text" id="ccF_img" value="${escapeHtml(d.imgurl || "")}" placeholder="点击上方「自动获取图标」或「上传本地图片」" style="flex:1;" />
                    </div>
                </div>

                <div class="field">
                    <label>友链分类标签（点选即可）</label>
                    <div class="chip-list" id="ccF_tagChips" style="margin-bottom:5px;"></div>
                    <input type="text" id="ccF_tags" value="${escapeHtml((d.tags || []).join(", "))}" placeholder="也可手动输入自定义标签（逗号分隔）" />
                </div>
            `;
            const refreshFriendTags = () => {
                renderToggleChips($("ccF_tagChips"), FRIEND_TAG_PRESETS, d.tags || [], (tag) => {
                    const arr = Array.isArray(d.tags) ? [...d.tags] : [];
                    const i = arr.indexOf(tag);
                    if (i >= 0) arr.splice(i, 1); else arr.push(tag);
                    d.tags = arr;
                    $("ccF_tags").value = arr.join(", ");
                    refreshFriendTags();
                    onDataChange();
                });
            };
            refreshFriendTags();

            $("ccF_url").addEventListener("input", (e) => { d.siteurl = e.target.value.trim(); onDataChange(); });
            $("ccF_url").addEventListener("blur", (e) => {
                const fixed = normalizeUrl(e.target.value);
                if (fixed && fixed !== e.target.value) {
                    e.target.value = fixed;
                    d.siteurl = fixed;
                    if (!d.imgurl) {
                        const fav = extractFaviconUrl(fixed);
                        if (fav) {
                            d.imgurl = fav;
                            $("ccF_img").value = fav;
                            $("ccF_thumb").src = fav;
                        }
                    }
                    onDataChange();
                }
            });
            $("ccF_autoIcon").addEventListener("click", () => {
                const fixed = normalizeUrl($("ccF_url").value);
                if (!fixed) return showToast("请先填写好友网站地址");
                $("ccF_url").value = fixed;
                d.siteurl = fixed;
                const fav = extractFaviconUrl(fixed);
                if (!fav) return showToast("网址格式无效，请检查后重试");
                d.imgurl = fav;
                $("ccF_img").value = fav;
                $("ccF_thumb").src = fav;
                onDataChange();
                showToast("✨ 已自动填入该网站的图标");
            });
            $("ccF_title").addEventListener("input", (e) => { d.title = e.target.value; onDataChange(); });
            $("ccF_desc").addEventListener("input", (e) => { d.desc = e.target.value; onDataChange(); });
            $("ccF_tags").addEventListener("input", (e) => { d.tags = parseTagsInput(e.target.value); refreshFriendTags(); onDataChange(); });
            $("ccF_img").addEventListener("input", (e) => {
                d.imgurl = e.target.value.trim();
                $("ccF_thumb").src = resolveItemImageUrl(d.imgurl);
                onDataChange();
            });
            $("ccF_uploadImg").addEventListener("click", () => $("ccF_imgFile").click());
            $("ccF_imgFile").addEventListener("change", async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                try {
                    const res = await uploadImageFile(file, "friends");
                    d.imgurl = res.url;
                    $("ccF_img").value = res.url;
                    $("ccF_thumb").src = resolveItemImageUrl(res.url);
                    onDataChange();
                    showToast("🖼 友链头像已上传");
                } catch (err) { showToast(err.message); }
                e.target.value = "";
            });
        }

        $("ccRawJson").value = JSON.stringify(currentData, null, 2);
    }

    $("ccRawJson").addEventListener("input", (e) => {
        try {
            currentData = JSON.parse(e.target.value);
            markDirty(true);
            renderLivePreview();
        } catch {}
    });

    function renderLivePreview() {
        const box = $("ccPreviewBox");
        const d = currentData || {};
        if (activeType === "albums") {
            const cover = resolveItemImageUrl(d.cover || "");
            const photos = Array.isArray(d.photos) ? d.photos : [];
            box.innerHTML = `
                <div class="cc-preview-card">
                    ${cover ? `<img class="cc-preview-hero" src="${escapeHtml(cover)}" />` : `<div class="cc-preview-hero-placeholder">尚未设置相册封面</div>`}
                    <div style="padding:14px;">
                        <div style="font-weight:800; font-size:16px; color:var(--text-strong); margin-bottom:4px;">${escapeHtml(d.title || "未命名相册")}</div>
                        <div style="font-size:12.5px; color:var(--text-muted); margin-bottom:10px;">${escapeHtml(d.description || "")}</div>
                        <div style="font-size:12px; color:var(--text-muted); display:flex; gap:12px; flex-wrap:wrap; margin-bottom:12px;">
                            <span>📷 ${photos.length} 张照片</span>
                            ${d.location ? `<span>📍 ${escapeHtml(d.location)}</span>` : ""}
                            <span>📅 ${escapeHtml(String(d.date || "").slice(0, 10))}</span>
                        </div>
                        <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:6px;">
                            ${photos.slice(0, 9).map((p) => `<img src="${escapeHtml(resolveItemImageUrl(p.src || ""))}" style="width:100%; aspect-ratio:1; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />`).join("")}
                        </div>
                    </div>
                </div>
            `;
        } else if (activeType === "diary") {
            const imgs = Array.isArray(d.images) ? d.images : [];
            box.innerHTML = `
                <div class="cc-preview-card" style="padding:16px;">
                    ${d.title ? `<div style="font-weight:700; font-size:15px; color:var(--text-strong); margin-bottom:6px;">${escapeHtml(d.title)}</div>` : ""}
                    <div style="font-size:13.5px; line-height:1.75; white-space:pre-wrap; margin-bottom:12px;">${escapeHtml(d.content || "")}</div>
                    ${imgs.length ? `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(105px, 1fr)); gap:8px; margin-bottom:10px;">
                        ${imgs.map((u) => `<img src="${escapeHtml(resolveItemImageUrl(u))}" style="width:100%; height:105px; object-fit:cover; border-radius:8px; border:1px solid var(--border);" />`).join("")}
                    </div>` : ""}
                    <div style="font-size:11.5px; color:var(--text-muted); border-top:1px solid var(--border-subtle); padding-top:8px;">🕐 ${escapeHtml(String(d.date || "").slice(0, 16).replace("T", " "))}</div>
                </div>
            `;
        } else if (activeType === "projects") {
            const cover = resolveItemImageUrl(d.image || "");
            box.innerHTML = `
                <div class="cc-preview-card">
                    ${cover ? `<img class="cc-preview-hero" src="${escapeHtml(cover)}" />` : ""}
                    <div style="padding:14px;">
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
                            <strong style="font-size:16px; color:var(--text-strong);">${escapeHtml(d.title || "未命名项目")}</strong>
                            <span class="badge badge-pin">${escapeHtml(d.status || "completed")}</span>
                        </div>
                        <div style="font-size:13px; color:var(--text-muted); line-height:1.6; margin-bottom:10px;">${escapeHtml(d.description || "")}</div>
                        <div class="chip-list">
                            ${(d.techStack || []).map((t) => `<span class="badge badge-pin">${escapeHtml(t)}</span>`).join("")}
                        </div>
                    </div>
                </div>
            `;
        } else if (activeType === "skills") {
            const col = d.color || "#7c8cff";
            const exp = d.experience || {};
            box.innerHTML = `
                <div class="cc-preview-card" style="padding:16px; border-left:4px solid ${escapeHtml(col)};">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                        <strong style="font-size:16px; color:${escapeHtml(col)};">${escapeHtml(d.name || "未命名技能")}</strong>
                        <span class="badge badge-pin">${escapeHtml(d.level || "intermediate")}</span>
                    </div>
                    <div style="font-size:13px; color:var(--text-muted); margin-bottom:10px;">${escapeHtml(d.description || "")}</div>
                    <div style="font-size:12px; color:var(--text-muted);">经验：${exp.years || 0} 年 ${exp.months || 0} 个月</div>
                </div>
            `;
        } else if (activeType === "timeline") {
            const col = d.color || "#7c8cff";
            box.innerHTML = `
                <div class="cc-preview-card" style="padding:16px; border-left:4px solid ${escapeHtml(col)};">
                    <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:4px;">📅 ${escapeHtml(d.startDate || "")} ~ ${escapeHtml(d.endDate || "至今")} ${d.organization ? `· ${escapeHtml(d.organization)}` : ""}</div>
                    <div style="font-weight:700; font-size:15.5px; color:var(--text-strong); margin-bottom:6px;">${escapeHtml(d.title || "未命名节点")}</div>
                    <div style="font-size:13px; color:var(--text-muted); line-height:1.6;">${escapeHtml(d.description || "")}</div>
                </div>
            `;
        } else if (activeType === "friends") {
            box.innerHTML = `
                <div class="cc-preview-card" style="padding:16px; display:flex; align-items:center; gap:14px;">
                    <img class="avatar-thumb" src="${escapeHtml(resolveItemImageUrl(d.imgurl || ""))}" onerror="this.style.opacity=0.2" />
                    <div style="min-width:0; flex:1;">
                        <div style="font-weight:700; font-size:15px; color:var(--text-strong);">${escapeHtml(d.title || "待填写站点名称")}</div>
                        <div style="font-size:12.5px; color:var(--text-muted); margin:4px 0;">${escapeHtml(d.desc || "待填写一句话简介")}</div>
                        <div style="font-size:11.5px; color:var(--primary); word-break:break-all;">${escapeHtml(d.siteurl || "")}</div>
                        <div class="chip-list" style="margin-top:6px;">
                            ${(d.tags || []).map((t) => `<span class="badge badge-pin">${escapeHtml(t)}</span>`).join("")}
                        </div>
                    </div>
                </div>
            `;
        }
    }

    async function saveCurrentItem({ silent = false } = {}) {
        autoSuggestFilename();
        if (activeType === "friends" && currentData.siteurl) {
            currentData.siteurl = normalizeUrl(currentData.siteurl);
        }
        const id = ($("ccFileIdInput").value || currentId || "").trim();
        if (!id) {
            if (!silent) showToast("请先填写标题或名称");
            return false;
        }
        try {
            const savedId = await invoke("save_content_item", {
                collection: activeType,
                id,
                originalId: currentOriginalId,
                data: currentData,
            });
            currentOriginalId = savedId;
            currentId = savedId;
            userEditedFilename = true;
            $("ccFileIdInput").value = savedId;
            $("ccDeleteBtn").style.display = "inline-flex";
            markDirty(false);
            if (!silent) showToast(`✅ 已保存${COLLECTIONS[activeType].label}`);
            items = await invoke("list_content_collection", { collection: activeType });
            renderItemList();
            return true;
        } catch (err) {
            showToast(`保存失败：${err}`);
            return false;
        }
    }

    $("ccSaveBtn").addEventListener("click", () => saveCurrentItem({ silent: false }));
    $("ccDeleteBtn").addEventListener("click", async () => {
        if (!currentOriginalId) return;
        if (!confirm(`确定删除这条${COLLECTIONS[activeType].label}吗？`)) return;
        try {
            await invoke("delete_content_item", { collection: activeType, id: currentOriginalId });
            markDirty(false);
            showToast("🗑 条目已删除");
            await loadType(activeType);
        } catch (err) {
            showToast(`删除失败：${err}`);
        }
    });

    return {
        loadType,
        saveCurrentItem,
        isDirty: () => dirty,
    };
};
