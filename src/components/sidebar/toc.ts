import { NAVBAR_HEIGHT, NAVBAR_GAP } from "@constants/layout";
import { widgetManager } from "@utils/widget";

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function safeDecodeHash(hash: string): string {
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    try {
        return decodeURIComponent(raw);
    } catch {
        return raw;
    }
}

function prefersReducedMotion(): boolean {
    return (
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

export class TableOfContents extends HTMLElement {
    tocEl: HTMLElement | null = null;
    visibleClass = "visible";
    anchorNavTarget: HTMLElement | null = null;
    anchorNavTimer: number | null = null;
    headingIdxMap = new Map<string, number>();
    headings: HTMLElement[] = [];
    tocEntries: HTMLAnchorElement[] = [];
    activeIndex = -1;
    activeIndicator: HTMLElement | null = null;
    _retryCount = 0;
    _retryTimer: number | null = null;
    _scrollRafId: number | null = null;
    _resizeObserver: ResizeObserver | null = null;
    _backToTopObserver: MutationObserver | null = null;
    _swupUnsubs: Array<() => void> = [];
    _swupEnableBound = false;

    _handleBtnClick = (e: Event) => {
        e.stopPropagation();
        const panel = this.querySelector(".toc-floating-panel");
        const isHidden =
            panel?.classList.contains("hidden") ||
            panel?.classList.contains("opacity-0");
        this.toggleFloatingPanel(!!isHidden);
    };

    _handleDocClick = (e: Event) => {
        const panel = this.querySelector(".toc-floating-panel");
        if (
            panel &&
            !panel.classList.contains("hidden") &&
            !panel.contains(e.target as Node)
        ) {
            this.toggleFloatingPanel(false);
        }
    };

    _handleDecrypted = () => {
        if (!this.isConnected) return;
        this._retryCount = 0;
        this.init();
    };

    _handleScroll = () => {
        if (this._scrollRafId !== null) return;
        this._scrollRafId = requestAnimationFrame(() => {
            this._scrollRafId = null;
            if (!this.isConnected) return;
            this.syncActiveFromScroll();
        });
    };

    _handleScrollEnd = () => {
        if (!this.isConnected) return;
        if (this.anchorNavTarget) {
            this.clearAnchorNavLock();
            this.syncActiveFromScroll();
        }
    };

    _handleSwupEnable = () => {
        this.setupSwupHooks();
    };

    getNavbarOffset(): number {
        const navbarHeight = parseInt(
            this.dataset.navbarHeight || NAVBAR_HEIGHT.toString(),
            10,
        );
        const gap = NAVBAR_GAP * 16;
        return navbarHeight + gap;
    }

    getTocWrapper(): HTMLElement | null {
        const isFloating = this.dataset.isFloating === "true";
        return isFloating
            ? (this.querySelector(".toc-floating-container") as HTMLElement | null)
            : (this.closest("widget-layout") as HTMLElement | null);
    }

    getScrollContainer(): HTMLElement | null {
        const isFloating = this.dataset.isFloating === "true";
        return isFloating
            ? (this.querySelector(".toc-floating-panel") as HTMLElement | null)
            : (this.closest(".toc-scroll-container") as HTMLElement | null);
    }

    clearAnchorNavLock() {
        this.anchorNavTarget = null;
        if (this.anchorNavTimer !== null) {
            window.clearTimeout(this.anchorNavTimer);
            this.anchorNavTimer = null;
        }
    }

    computeActiveIndex(): number {
        if (!this.headings.length) return -1;

        const scrollHeight = document.documentElement.scrollHeight;
        if (window.innerHeight + window.scrollY >= scrollHeight - 4) {
            return this.headings.length - 1;
        }

        const threshold = this.getNavbarOffset() + 24;
        let activeIdx = -1;
        for (let i = 0; i < this.headings.length; i++) {
            const rect = this.headings[i].getBoundingClientRect();
            if (rect.top <= threshold) {
                activeIdx = i;
            } else {
                break;
            }
        }
        return activeIdx === -1 ? 0 : activeIdx;
    }

    applyActiveIndex(idx: number, allowAutoScroll = true) {
        if (!this.tocEntries.length) return;
        const clampedIdx = Math.max(0, Math.min(idx, this.tocEntries.length - 1));
        this.activeIndex = clampedIdx;

        for (let i = 0; i < this.tocEntries.length; i++) {
            const entry = this.tocEntries[i];
            const isActive = i === clampedIdx;
            entry.classList.toggle(this.visibleClass, isActive);
            if (isActive) {
                entry.setAttribute("aria-current", "location");
            } else {
                entry.removeAttribute("aria-current");
            }
        }

        const activeEntry = this.tocEntries[clampedIdx];
        if (this.activeIndicator && activeEntry) {
            const top = activeEntry.offsetTop;
            const height = activeEntry.offsetHeight;
            if (height > 0) {
                this.activeIndicator.style.top = `${top}px`;
                this.activeIndicator.style.height = `${height}px`;
                this.activeIndicator.style.opacity = "1";
            }
        }

        if (allowAutoScroll) {
            this.scrollToActiveHeading(activeEntry);
        }
    }

    syncActiveFromScroll() {
        if (!this.headings.length || !this.tocEntries.length) return;
        if (this.anchorNavTarget) return;

        const nextIdx = this.computeActiveIndex();
        if (nextIdx !== -1) {
            const changed = nextIdx !== this.activeIndex;
            this.applyActiveIndex(nextIdx, changed);
        }
    }

    scrollToActiveHeading(activeEntry?: HTMLAnchorElement) {
        if (this.anchorNavTarget || !this.tocEl) return;
        const target =
            activeEntry ||
            this.tocEntries[this.activeIndex] ||
            this.querySelector<HTMLAnchorElement>(`.${this.visibleClass}`);
        if (!target) return;

        const tocHeight = this.tocEl.clientHeight;
        if (tocHeight <= 0 || this.tocEl.scrollHeight <= tocHeight) return;

        const entryTop = target.offsetTop;
        const entryBottom = entryTop + target.offsetHeight;
        const viewTop = this.tocEl.scrollTop;
        const viewBottom = viewTop + tocHeight;
        const padding = 28;

        if (entryTop < viewTop + padding || entryBottom > viewBottom - padding) {
            const desiredTop = Math.max(
                0,
                entryTop - tocHeight * 0.35 + target.offsetHeight * 0.5,
            );
            this.tocEl.scrollTo({
                top: desiredTop,
                left: 0,
                behavior: prefersReducedMotion() ? "auto" : "smooth",
            });
        }
    }

    handleAnchorClick = (event: Event) => {
        const anchor = event
            .composedPath()
            .find((element): element is HTMLAnchorElement => element instanceof HTMLAnchorElement);

        if (!anchor) return;
        const hash = anchor.getAttribute("href");
        if (!hash || !hash.startsWith("#")) return;

        event.preventDefault();
        event.stopPropagation();

        const id = safeDecodeHash(hash);
        const targetElement = document.getElementById(id);
        const idx = this.headingIdxMap.get(id);

        if (targetElement) {
            if (!targetElement.hasAttribute("tabindex")) {
                targetElement.setAttribute("tabindex", "-1");
            }
            const targetTop = Math.max(
                0,
                targetElement.getBoundingClientRect().top +
                    window.scrollY -
                    this.getNavbarOffset(),
            );
            this.clearAnchorNavLock();
            this.anchorNavTarget = targetElement;
            if (idx !== undefined) {
                this.applyActiveIndex(idx, false);
            }
            window.scrollTo({
                top: targetTop,
                behavior: prefersReducedMotion() ? "auto" : "smooth",
            });
            this.anchorNavTimer = window.setTimeout(() => {
                this.clearAnchorNavLock();
                this.syncActiveFromScroll();
            }, 800);
        }

        if (this.dataset.isFloating === "true") {
            this.toggleFloatingPanel(false);
        }
    };

    isPostPage() {
        return (
            window.location.pathname.includes("/posts/") ||
            document.querySelector(".custom-md, .markdown-content") !== null
        );
    }

    updateFloatingPosition = () => {
        if (this.dataset.isFloating !== "true") return;
        const container = this.querySelector(".toc-floating-container") as HTMLElement | null;
        const backToTopBtn = document.getElementById("back-to-top-btn");
        if (!container || !backToTopBtn) return;

        if (backToTopBtn.classList.contains("hide")) {
            container.classList.remove("move-up");
        } else {
            container.classList.add("move-up");
        }
    };

    toggleFloatingPanel(show: boolean) {
        const panel = this.querySelector(".toc-floating-panel");
        if (!panel) return;
        if (show) {
            panel.classList.remove("hidden");
            requestAnimationFrame(() => {
                panel.classList.remove("opacity-0", "translate-y-4", "pointer-events-none");
                if (this.activeIndex >= 0) {
                    this.applyActiveIndex(this.activeIndex, true);
                }
            });
        } else {
            panel.classList.add("opacity-0", "translate-y-4", "pointer-events-none");
            setTimeout(() => {
                if (panel.classList.contains("opacity-0")) {
                    panel.classList.add("hidden");
                }
            }, 300);
        }
    }

    hideWrapper(tocWrapper: HTMLElement) {
        const isFloating = this.dataset.isFloating === "true";
        if (!isFloating) {
            tocWrapper.style.maxHeight = "";
        }
        tocWrapper.classList.add("toc-hide");
    }

    showWrapper(tocWrapper: HTMLElement) {
        const isFloating = this.dataset.isFloating === "true";
        if (!isFloating) {
            tocWrapper.style.maxHeight = "";
        }
        tocWrapper.classList.remove("toc-hide");
    }

    regenerateTOC(): boolean {
        const tocWrapper = this.getTocWrapper();
        if (!tocWrapper) return false;

        const headings = widgetManager.getPageHeadings();
        const isPost = this.isPostPage();

        if (headings.length === 0 && isPost && this._retryCount < 3) {
            this._retryCount++;
            if (this._retryTimer !== null) {
                window.clearTimeout(this._retryTimer);
            }
            this._retryTimer = window.setTimeout(() => {
                this._retryTimer = null;
                if (this.isConnected) this.init();
            }, 120);
            return false;
        }
        this._retryCount = 0;

        const maxLevel = parseInt(this.dataset.depth || "3", 10);
        const minDepth =
            headings.length > 0 ? Math.min(...headings.map((h) => h.depth)) : 1;
        const filteredHeadings = headings.filter(
            (heading) => heading.depth < minDepth + maxLevel,
        );

        const innerContent = this.querySelector(".toc-inner-content");
        if (filteredHeadings.length === 0) {
            if (innerContent) {
                innerContent.innerHTML = "";
            }
            this.hideWrapper(tocWrapper);
            return false;
        }

        if (innerContent) {
            const existingSlugs = Array.from(
                innerContent.querySelectorAll<HTMLAnchorElement>("a[href^='#']"),
            ).map((a) => safeDecodeHash(a.getAttribute("href") || ""));
            const desiredSlugs = filteredHeadings.map((h) => h.slug);
            const hasIndicator = !!innerContent.querySelector(".active-indicator");
            const matchesExisting =
                hasIndicator &&
                existingSlugs.length === desiredSlugs.length &&
                existingSlugs.every((slug, index) => slug === desiredSlugs[index]);

            if (!matchesExisting) {
                let heading1Count = 1;
                const tocHTML = filteredHeadings
                    .map((heading) => {
                        const isTopLevel = heading.depth === minDepth;
                        const isSecondLevel = heading.depth === minDepth + 1;
                        const depthClass = isTopLevel
                            ? ""
                            : isSecondLevel
                              ? "ml-4"
                              : "ml-8";
                        const badgeContent = isTopLevel
                            ? String(heading1Count++)
                            : isSecondLevel
                              ? '<div class="transition w-2 h-2 rounded-[0.1875rem] bg-(--toc-badge-bg)"></div>'
                              : '<div class="transition w-1.5 h-1.5 rounded-xs bg-black/15 dark:bg-white/25"></div>';
                        const safeSlug = encodeURIComponent(heading.slug);
                        const safeText = escapeHtml(heading.text);
                        return `<a href="#${safeSlug}" class="toc-entry px-2 flex items-start gap-2 relative z-10 transition w-full min-h-9 rounded-xl hover:bg-(--toc-btn-hover) active:bg-(--toc-btn-active) py-2 no-underline">
                            <div class="transition w-5 h-5 mt-0.5 shrink-0 rounded-lg text-xs flex items-center justify-center font-bold ${depthClass} ${isTopLevel ? "bg-(--toc-badge-bg) text-(--btn-content)" : ""}">
                                ${badgeContent}
                            </div>
                            <div class="transition text-sm min-w-0 break-words leading-snug ${heading.depth <= minDepth + 1 ? "text-50" : "text-30"}">${safeText}</div>
                        </a>`;
                    })
                    .join("");

                innerContent.innerHTML =
                    tocHTML +
                    '<div class="active-indicator -z-10 absolute left-0 right-0 rounded-xl transition-all duration-200 pointer-events-none bg-(--toc-btn-hover)" style="opacity: 0"></div>';
            }
        }

        // 先填充目录内容再展示，彻底避免空高度锁死 maxHeight 的截断闪烁
        this.showWrapper(tocWrapper);
        return true;
    }

    observeContentResize() {
        this._resizeObserver?.disconnect();
        if (typeof ResizeObserver === "undefined") return;
        const contentRoot =
            document.querySelector(".custom-md") ||
            document.querySelector(".markdown-content");
        if (!contentRoot) return;
        this._resizeObserver = new ResizeObserver(() => {
            if (!this.isConnected) return;
            this._handleScroll();
        });
        this._resizeObserver.observe(contentRoot);
    }

    init() {
        if (!this.isConnected) return;

        this.headingIdxMap.clear();
        this.headings = [];
        this.tocEntries = [];
        this.activeIndex = -1;
        this.clearAnchorNavLock();

        if (!this.regenerateTOC()) return;

        this.tocEl = this.getScrollContainer();
        this.activeIndicator = this.querySelector(".active-indicator");

        if (this.dataset.isFloating === "true") {
            const btn = this.querySelector(".toc-floating-btn");
            btn?.removeEventListener("click", this._handleBtnClick);
            btn?.addEventListener("click", this._handleBtnClick);

            document.removeEventListener("click", this._handleDocClick);
            document.addEventListener("click", this._handleDocClick);

            const backToTopBtn = document.getElementById("back-to-top-btn");
            if (backToTopBtn) {
                this._backToTopObserver?.disconnect();
                this._backToTopObserver = new MutationObserver((mutations) => {
                    mutations.forEach((mutation) => {
                        if (
                            mutation.type === "attributes" &&
                            mutation.attributeName === "class"
                        ) {
                            this.updateFloatingPosition();
                        }
                    });
                });
                this._backToTopObserver.observe(backToTopBtn, { attributes: true });
                this.updateFloatingPosition();
            }
        }

        const allEntries = Array.from(
            this.querySelectorAll<HTMLAnchorElement>("a[href^='#']"),
        );
        const validHeadings: HTMLElement[] = [];
        const validEntries: HTMLAnchorElement[] = [];

        for (let i = 0; i < allEntries.length; i++) {
            const entry = allEntries[i];
            const rawHref = entry.getAttribute("href") || "";
            const id = safeDecodeHash(rawHref);
            const heading = document.getElementById(id);
            if (heading instanceof HTMLElement) {
                validHeadings.push(heading);
                validEntries.push(entry);
                this.headingIdxMap.set(id, validEntries.length - 1);
            }
        }

        this.headings = validHeadings;
        this.tocEntries = validEntries;

        if (this.tocEntries.length === 0) return;

        this.observeContentResize();
        requestAnimationFrame(() => {
            if (!this.isConnected) return;
            const initialIdx = this.computeActiveIndex();
            if (initialIdx !== -1) {
                this.applyActiveIndex(initialIdx, false);
            }
        });
    }

    teardownSwupHooks() {
        while (this._swupUnsubs.length > 0) {
            const unsub = this._swupUnsubs.pop();
            try {
                unsub?.();
            } catch {
                // Ignore if Swup instance was replaced
            }
        }
    }

    setupSwupHooks() {
        if (!window.swup?.hooks) return;
        this.teardownSwupHooks();

        // 仅持久化于容器之外的悬浮 TOC 需要跨 Swup 切页手动同步；
        // 侧边栏内的 TOC 随 #left-sidebar / #right-sidebar / #middle-sidebar 替换时由 connectedCallback 自动初始化。
        if (this.dataset.isFloating !== "true") return;

        const onVisitStart = () => {
            if (!this.isConnected) return;
            const tocWrapper = this.getTocWrapper();
            if (tocWrapper) {
                this.toggleFloatingPanel(false);
                this.hideWrapper(tocWrapper);
            }
        };

        const onContentReplace = () => {
            if (!this.isConnected) return;
            this._retryCount = 0;
            requestAnimationFrame(() => {
                if (this.isConnected) this.init();
            });
        };

        const unsubStart = window.swup.hooks.on("visit:start", onVisitStart);
        const unsubReplace = window.swup.hooks.on("content:replace", onContentReplace);

        if (typeof unsubStart === "function") {
            this._swupUnsubs.push(unsubStart);
        } else {
            this._swupUnsubs.push(() =>
                window.swup?.hooks?.off?.("visit:start", onVisitStart),
            );
        }
        if (typeof unsubReplace === "function") {
            this._swupUnsubs.push(unsubReplace);
        } else {
            this._swupUnsubs.push(() =>
                window.swup?.hooks?.off?.("content:replace", onContentReplace),
            );
        }
    }

    connectedCallback() {
        this.addEventListener("click", this.handleAnchorClick, { capture: true });
        window.addEventListener("scroll", this._handleScroll, { passive: true });
        window.addEventListener("resize", this._handleScroll, { passive: true });
        window.addEventListener("scrollend", this._handleScrollEnd, { passive: true });
        window.addEventListener("content-decrypted", this._handleDecrypted);

        // 立即初始化（不再空等 300ms 导致 Swup 切换进入文章页时空白/闪烁）
        requestAnimationFrame(() => {
            if (this.isConnected) this.init();
        });

        if (window.swup?.hooks) {
            this.setupSwupHooks();
        } else if (!this._swupEnableBound) {
            this._swupEnableBound = true;
            document.addEventListener("swup:enable", this._handleSwupEnable, {
                once: true,
            });
        }
    }

    disconnectedCallback() {
        if (this._retryTimer !== null) {
            window.clearTimeout(this._retryTimer);
            this._retryTimer = null;
        }
        if (this._scrollRafId !== null) {
            cancelAnimationFrame(this._scrollRafId);
            this._scrollRafId = null;
        }
        this.clearAnchorNavLock();
        this._resizeObserver?.disconnect();
        this._resizeObserver = null;
        this._backToTopObserver?.disconnect();
        this._backToTopObserver = null;

        this.removeEventListener("click", this.handleAnchorClick, { capture: true });
        window.removeEventListener("scroll", this._handleScroll);
        window.removeEventListener("resize", this._handleScroll);
        window.removeEventListener("scrollend", this._handleScrollEnd);
        window.removeEventListener("content-decrypted", this._handleDecrypted);
        if (this._swupEnableBound) {
            document.removeEventListener("swup:enable", this._handleSwupEnable);
            this._swupEnableBound = false;
        }
        this.teardownSwupHooks();

        const btn = this.querySelector(".toc-floating-btn");
        btn?.removeEventListener("click", this._handleBtnClick);
        document.removeEventListener("click", this._handleDocClick);
    }
}

if (!customElements.get("table-of-contents")) {
    customElements.define("table-of-contents", TableOfContents);
}
