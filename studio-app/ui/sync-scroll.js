/**
 * 基于源码行号锚点 (data-line-start) + 离屏镜像折行测高 + 图片高度缓存 + rAF 缓动插值
 * 彻底解决插入图片/代码块后双栏滚动严重偏移、编辑打字时预览区乱跳的问题。
 */
window.createMarkdownSyncController = function createMarkdownSyncController(textarea, previewEl, options = {}) {
    const imgHeightCache = new Map();
    let enabled = true;
    let editorLineTops = [0]; // editorLineTops[lineIdx] = pixel top in textarea content
    let previewAnchors = [];  // [{ line, top }]
    let activeDriver = null;  // 'editor' | 'preview' | null
    let driverUnlockTimer = null;
    let rafId = null;
    let targetScrollEl = null;
    let targetScrollTop = 0;
    let mirrorEl = null;
    let measureDirty = true;

    function ensureMirror() {
        if (mirrorEl) return mirrorEl;
        mirrorEl = document.createElement("div");
        mirrorEl.setAttribute("aria-hidden", "true");
        Object.assign(mirrorEl.style, {
            position: "fixed",
            top: "-99999px",
            left: "-99999px",
            visibility: "hidden",
            pointerEvents: "none",
            whiteSpace: "pre-wrap",
            wordWrap: "break-word",
            overflowWrap: "break-word",
            boxSizing: "border-box",
            zIndex: "-1",
        });
        document.body.appendChild(mirrorEl);
        return mirrorEl;
    }

    function measureEditorLines() {
        const mirror = ensureMirror();
        const cs = getComputedStyle(textarea);
        const width = textarea.clientWidth;
        if (width <= 0) {
            editorLineTops = [0];
            return;
        }
        mirror.style.width = `${width}px`;
        mirror.style.padding = cs.padding;
        mirror.style.fontFamily = cs.fontFamily;
        mirror.style.fontSize = cs.fontSize;
        mirror.style.lineHeight = cs.lineHeight;
        mirror.style.letterSpacing = cs.letterSpacing;
        mirror.style.tabSize = cs.tabSize || "4";

        const lines = textarea.value.replace(/\r\n/g, "\n").split("\n");
        const frag = document.createDocumentFragment();
        const spans = new Array(lines.length);
        for (let i = 0; i < lines.length; i++) {
            const div = document.createElement("div");
            div.textContent = lines[i].length ? lines[i] : "\u200b";
            frag.appendChild(div);
            spans[i] = div;
        }
        mirror.innerHTML = "";
        mirror.appendChild(frag);

        const baseTop = spans.length ? spans[0].offsetTop : 0;
        const tops = new Array(lines.length + 1);
        for (let i = 0; i < lines.length; i++) {
            tops[i] = spans[i].offsetTop - baseTop;
        }
        const last = spans[spans.length - 1];
        tops[lines.length] = last ? (last.offsetTop - baseTop + last.offsetHeight) : 0;
        editorLineTops = tops;
        measureDirty = false;
    }

    function collectPreviewAnchors() {
        const nodes = previewEl.querySelectorAll(".md-block-anchor[data-line-start]");
        const containerRect = previewEl.getBoundingClientRect();
        const scrollTop = previewEl.scrollTop;
        const map = new Map();

        nodes.forEach((node) => {
            const line = Number(node.dataset.lineStart);
            if (!Number.isFinite(line)) return;
            const top = node.getBoundingClientRect().top - containerRect.top + scrollTop;
            if (!map.has(line)) {
                map.set(line, Math.max(0, top));
            }
        });

        const anchors = Array.from(map.entries())
            .map(([line, top]) => ({ line, top }))
            .sort((a, b) => a.line - b.line);

        const totalLines = Math.max(1, editorLineTops.length - 1);
        const maxPreviewTop = Math.max(0, previewEl.scrollHeight - previewEl.clientHeight);

        if (anchors.length === 0 || anchors[0].line > 0) {
            anchors.unshift({ line: 0, top: 0 });
        } else {
            anchors[0].top = Math.min(anchors[0].top, 0);
        }

        // 确保末尾有封顶锚点（避免最后几行无法滚到底）
        const lastAnchor = anchors[anchors.length - 1];
        if (!lastAnchor || lastAnchor.line < totalLines) {
            anchors.push({
                line: totalLines,
                top: Math.max(lastAnchor ? lastAnchor.top : 0, previewEl.scrollHeight),
            });
        }

        // 单调非递减清洗，防止嵌套元素或负 margin 造成倒跳
        for (let i = 1; i < anchors.length; i++) {
            if (anchors[i].top < anchors[i - 1].top) {
                anchors[i].top = anchors[i - 1].top;
            }
        }

        previewAnchors = anchors;
        return { anchors, maxPreviewTop };
    }

    function scrollTopToFractionalLine(scrollTop) {
        if (measureDirty) measureEditorLines();
        const tops = editorLineTops;
        const lastIdx = tops.length - 1;
        if (lastIdx <= 0) return 0;
        if (scrollTop <= 0) return 0;
        if (scrollTop >= tops[lastIdx]) return lastIdx;

        // 二分查找
        let lo = 0;
        let hi = lastIdx - 1;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (tops[mid] <= scrollTop && scrollTop < tops[mid + 1]) {
                const span = Math.max(1, tops[mid + 1] - tops[mid]);
                return mid + (scrollTop - tops[mid]) / span;
            }
            if (tops[mid] > scrollTop) hi = mid - 1;
            else lo = mid + 1;
        }
        return lastIdx;
    }

    function fractionalLineToEditorTop(line) {
        if (measureDirty) measureEditorLines();
        const tops = editorLineTops;
        const lastIdx = tops.length - 1;
        if (lastIdx <= 0) return 0;
        const clamped = Math.max(0, Math.min(lastIdx, line));
        const idx = Math.floor(clamped);
        const frac = clamped - idx;
        if (idx >= lastIdx) return tops[lastIdx];
        return tops[idx] + frac * (tops[idx + 1] - tops[idx]);
    }

    function lineToPreviewTop(line) {
        if (previewAnchors.length < 2) collectPreviewAnchors();
        const anchors = previewAnchors;
        if (anchors.length === 0) return 0;
        if (line <= anchors[0].line) return anchors[0].top;
        const last = anchors[anchors.length - 1];
        if (line >= last.line) return last.top;

        for (let i = 0; i < anchors.length - 1; i++) {
            const a = anchors[i];
            const b = anchors[i + 1];
            if (line >= a.line && line <= b.line) {
                const span = Math.max(0.0001, b.line - a.line);
                const ratio = (line - a.line) / span;
                return a.top + ratio * (b.top - a.top);
            }
        }
        return last.top;
    }

    function previewTopToLine(pvTop) {
        if (previewAnchors.length < 2) collectPreviewAnchors();
        const anchors = previewAnchors;
        if (anchors.length === 0) return 0;
        if (pvTop <= anchors[0].top) return anchors[0].line;
        const last = anchors[anchors.length - 1];
        if (pvTop >= last.top) return last.line;

        for (let i = 0; i < anchors.length - 1; i++) {
            const a = anchors[i];
            const b = anchors[i + 1];
            if (pvTop >= a.top && pvTop <= b.top) {
                const span = Math.max(0.0001, b.top - a.top);
                const ratio = (pvTop - a.top) / span;
                return a.line + ratio * (b.line - a.line);
            }
        }
        return last.line;
    }

    function animateScroll(el, destTop, immediate = false) {
        const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
        const clamped = Math.max(0, Math.min(maxTop, destTop));

        if (immediate) {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            el.scrollTop = clamped;
            return;
        }

        targetScrollEl = el;
        targetScrollTop = clamped;

        if (rafId) return;
        const step = () => {
            if (!targetScrollEl) {
                rafId = null;
                return;
            }
            const cur = targetScrollEl.scrollTop;
            const diff = targetScrollTop - cur;
            if (Math.abs(diff) < 0.8) {
                targetScrollEl.scrollTop = targetScrollTop;
                rafId = null;
                return;
            }
            // 丝滑阻尼插值
            targetScrollEl.scrollTop = cur + diff * 0.28;
            rafId = requestAnimationFrame(step);
        };
        rafId = requestAnimationFrame(step);
    }

    function computePreviewTargetForEditor() {
        const maxEd = textarea.scrollHeight - textarea.clientHeight;
        const maxPv = previewEl.scrollHeight - previewEl.clientHeight;
        if (maxPv <= 0) return 0;
        if (textarea.scrollTop <= 2) return 0;
        if (maxEd > 0 && textarea.scrollTop >= maxEd - 2) return maxPv;

        // 以视口上方 22% 处作为阅读焦点的锚定基准，观感最自然
        const anchorOffset = Math.min(textarea.clientHeight * 0.22, 120);
        const line = scrollTopToFractionalLine(textarea.scrollTop + anchorOffset);
        const rawPvTop = lineToPreviewTop(line) - anchorOffset;
        return Math.max(0, Math.min(maxPv, rawPvTop));
    }

    function computeEditorTargetForPreview() {
        const maxEd = textarea.scrollHeight - textarea.clientHeight;
        const maxPv = previewEl.scrollHeight - previewEl.clientHeight;
        if (maxEd <= 0) return 0;
        if (previewEl.scrollTop <= 2) return 0;
        if (maxPv > 0 && previewEl.scrollTop >= maxPv - 2) return maxEd;

        const anchorOffset = Math.min(previewEl.clientHeight * 0.22, 120);
        const line = previewTopToLine(previewEl.scrollTop + anchorOffset);
        const rawEdTop = fractionalLineToEditorTop(line) - anchorOffset;
        return Math.max(0, Math.min(maxEd, rawEdTop));
    }

    function lockDriver(who) {
        activeDriver = who;
        clearTimeout(driverUnlockTimer);
        driverUnlockTimer = setTimeout(() => {
            activeDriver = null;
        }, 180);
    }

    function onEditorScroll() {
        if (!enabled || activeDriver === "preview") return;
        lockDriver("editor");
        const dest = computePreviewTargetForEditor();
        animateScroll(previewEl, dest, false);
    }

    function onPreviewScroll() {
        if (!enabled || activeDriver === "editor") return;
        lockDriver("preview");
        const dest = computeEditorTargetForPreview();
        animateScroll(textarea, dest, false);
    }

    function captureImageHeights() {
        previewEl.querySelectorAll("img").forEach((img) => {
            const src = img.getAttribute("src");
            if (src && img.offsetHeight > 16) {
                imgHeightCache.set(src, img.offsetHeight);
            }
        });
    }

    /**
     * 安全更新预览区 HTML：
     * 1) 更新前缓存已有图片的渲染高度，避免重载瞬间塌陷导致滚动条猛跳；
     * 2) 更新后立即重新采样行号锚点，并将预览区平滑锚定到当前编辑区位置；
     * 3) 监听新图片加载完成，加载后重新校准锚点与滚动位置。
     */
    function applyPreviewHtml(html, { immediate = true } = {}) {
        captureImageHeights();
        measureDirty = true;

        previewEl.innerHTML = html || '<p style="color: var(--text-muted);">暂无内容</p>';

        // 预先赋予已缓存图片高度，彻底消除打字时的高度塌陷闪烁
        previewEl.querySelectorAll("img").forEach((img) => {
            const src = img.getAttribute("src");
            const cachedH = src ? imgHeightCache.get(src) : null;
            if (cachedH && !img.complete) {
                img.style.minHeight = `${cachedH}px`;
            }
            const onSettled = () => {
                img.style.minHeight = "";
                if (src && img.offsetHeight > 16) {
                    imgHeightCache.set(src, img.offsetHeight);
                }
                collectPreviewAnchors();
                if (enabled && activeDriver !== "preview") {
                    lockDriver("editor");
                    animateScroll(previewEl, computePreviewTargetForEditor(), true);
                }
            };
            if (img.complete) {
                if (src && img.offsetHeight > 16) imgHeightCache.set(src, img.offsetHeight);
            } else {
                img.addEventListener("load", onSettled, { once: true });
                img.addEventListener("error", onSettled, { once: true });
            }
        });

        // 测量行高并收集锚点，立刻稳住预览区在对应位置
        measureEditorLines();
        collectPreviewAnchors();

        if (enabled) {
            lockDriver("editor");
            animateScroll(previewEl, computePreviewTargetForEditor(), immediate);
        }
    }

    function syncNow(immediate = false) {
        if (!enabled) return;
        measureEditorLines();
        collectPreviewAnchors();
        lockDriver("editor");
        animateScroll(previewEl, computePreviewTargetForEditor(), immediate);
    }

    function setEnabled(val) {
        enabled = Boolean(val);
        if (enabled) syncNow(false);
    }

    function markDirty() {
        measureDirty = true;
    }

    textarea.addEventListener("scroll", onEditorScroll, { passive: true });
    previewEl.addEventListener("scroll", onPreviewScroll, { passive: true });

    const ro = new ResizeObserver(() => {
        measureDirty = true;
        if (previewEl.offsetParent !== null) {
            measureEditorLines();
            collectPreviewAnchors();
        }
    });
    ro.observe(textarea);
    ro.observe(previewEl);

    return {
        applyPreviewHtml,
        syncNow,
        setEnabled,
        markDirty,
        isEnabled: () => enabled,
    };
};
