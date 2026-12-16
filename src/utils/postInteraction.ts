import type { PostInteractionProvider } from "@/types/config";

export interface PostStats {
    views: number;
    likes: number;
}

interface CachedPostStats extends PostStats {
    updatedAt: number;
}

interface RuntimeConfig {
    enable: boolean;
    provider: PostInteractionProvider;
    namespace: string;
    apiBaseUrl: string;
}

const ABACUS_BASE_URL = "https://abacus.jasoncameron.dev";
const REQUEST_TIMEOUT_MS = 6000;
const CACHE_TTL_MS = 60 * 1000;
const MAX_CONCURRENT_REQUESTS = 4;

const CACHE_STORAGE_KEY = "twilight:post-stats:cache:v1";
const LIKED_STORAGE_KEY = "twilight:post-likes:v1";
const VIEWED_SESSION_KEY = "twilight:post-viewed:v1";

const memoryCache = new Map<string, CachedPostStats>();
const inFlightFetches = new Map<string, Promise<PostStats>>();
const pendingLikeSlugs = new Set<string>();

let activeRequests = 0;
const requestQueue: Array<() => void> = [];
let cardObserver: IntersectionObserver | null = null;
let globalClickBound = false;

function runWithConcurrency<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const execute = () => {
            activeRequests++;
            task()
                .then(resolve, reject)
                .finally(() => {
                    activeRequests--;
                    const next = requestQueue.shift();
                    if (next) next();
                });
        };

        if (activeRequests < MAX_CONCURRENT_REQUESTS) {
            execute();
        } else {
            requestQueue.push(execute);
        }
    });
}

function getRuntimeConfig(): RuntimeConfig {
    const carrier = document.getElementById("config-carrier");
    const enable = carrier?.dataset.postInteractionEnable !== "false";
    const rawProvider = carrier?.dataset.postInteractionProvider;
    const provider: PostInteractionProvider =
        rawProvider === "custom" || rawProvider === "local" || rawProvider === "abacus"
            ? rawProvider
            : "abacus";
    const namespace =
        carrier?.dataset.postInteractionNamespace?.trim() || "twilight-blog";
    const apiBaseUrl =
        carrier?.dataset.postInteractionApiBaseUrl?.trim().replace(/\/+$/, "") || "";

    return {
        enable,
        provider: provider === "custom" && !apiBaseUrl ? "local" : provider,
        namespace,
        apiBaseUrl,
    };
}

function fnv1aHex(input: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 将任意文章 slug 规范化为安全、稳定、无冲突的计数器 Key（适配 Abacus / KV）
 */
export function normalizePostKey(slug: string): string {
    const trimmed = slug
        .trim()
        .replace(/^\/+|\/+$/g, "")
        .replace(/^posts\//i, "");
    const ascii = trimmed
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "");

    const needsHash =
        !ascii || ascii !== trimmed.toLowerCase() || ascii.length > 48 || ascii.length < 2;

    if (!needsHash) {
        return ascii;
    }

    const prefix = ascii ? `${ascii.slice(0, 38)}-` : "post-";
    return `${prefix}${fnv1aHex(trimmed || "index")}`;
}

export function formatCount(count: number): string {
    const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    if (safe >= 10000) {
        return `${(safe / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return safe.toLocaleString();
}

function safeReadStorage<T>(storage: Storage, key: string, fallback: T): T {
    try {
        const raw = storage.getItem(key);
        if (!raw) return fallback;
        return JSON.parse(raw) as T;
    } catch {
        return fallback;
    }
}

function safeWriteStorage(storage: Storage, key: string, value: unknown): void {
    try {
        storage.setItem(key, JSON.stringify(value));
    } catch {
        // Ignore storage quota or privacy-mode errors
    }
}

function getLocalCacheMap(): Record<string, CachedPostStats> {
    return safeReadStorage<Record<string, CachedPostStats>>(
        window.localStorage,
        CACHE_STORAGE_KEY,
        {},
    );
}

function readCachedStats(slug: string): CachedPostStats | null {
    const mem = memoryCache.get(slug);
    if (mem) return mem;

    const stored = getLocalCacheMap()[slug];
    if (stored && typeof stored.views === "number" && typeof stored.likes === "number") {
        memoryCache.set(slug, stored);
        return stored;
    }
    return null;
}

function writeCachedStats(slug: string, stats: PostStats): CachedPostStats {
    const entry: CachedPostStats = {
        views: Math.max(0, Math.floor(stats.views)),
        likes: Math.max(0, Math.floor(stats.likes)),
        updatedAt: Date.now(),
    };
    memoryCache.set(slug, entry);

    const map = getLocalCacheMap();
    map[slug] = entry;
    safeWriteStorage(window.localStorage, CACHE_STORAGE_KEY, map);
    return entry;
}

function getLikedMap(): Record<string, boolean> {
    return safeReadStorage<Record<string, boolean>>(
        window.localStorage,
        LIKED_STORAGE_KEY,
        {},
    );
}

export function isPostLiked(slug: string): boolean {
    return Boolean(getLikedMap()[slug]);
}

function setPostLiked(slug: string, liked: boolean): void {
    const map = getLikedMap();
    if (liked) {
        map[slug] = true;
    } else {
        delete map[slug];
    }
    safeWriteStorage(window.localStorage, LIKED_STORAGE_KEY, map);
}

function hasViewedInSession(slug: string): boolean {
    const map = safeReadStorage<Record<string, boolean>>(
        window.sessionStorage,
        VIEWED_SESSION_KEY,
        {},
    );
    return Boolean(map[slug]);
}

function markViewedInSession(slug: string): void {
    const map = safeReadStorage<Record<string, boolean>>(
        window.sessionStorage,
        VIEWED_SESSION_KEY,
        {},
    );
    map[slug] = true;
    safeWriteStorage(window.sessionStorage, VIEWED_SESSION_KEY, map);
}

async function fetchJsonWithTimeout<T>(
    url: string,
    init?: RequestInit,
): Promise<{ status: number; data: T | null }> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(url, {
            ...init,
            signal: controller.signal,
            mode: "cors",
        });

        if (res.status === 404) {
            return { status: 404, data: null };
        }
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as T;
        return { status: res.status, data };
    } finally {
        window.clearTimeout(timer);
    }
}

function parseAbacusValue(data: { value?: number | string } | null): number {
    if (!data || data.value === undefined || data.value === null) return 0;
    const parsed = Number(data.value);
    return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

async function abacusRequest(
    action: "get" | "hit",
    namespace: string,
    counterKey: string,
): Promise<number> {
    const encodedNs = encodeURIComponent(namespace);
    const encodedKey = encodeURIComponent(counterKey);
    const url = `${ABACUS_BASE_URL}/${action}/${encodedNs}/${encodedKey}`;
    const { status, data } = await runWithConcurrency(() =>
        fetchJsonWithTimeout<{ value?: number | string }>(url, {
            method: "GET",
            cache: "no-store",
        }),
    );
    if (status === 404) return 0;
    return parseAbacusValue(data);
}

async function fetchStatsFromProvider(
    slug: string,
    config: RuntimeConfig,
): Promise<PostStats> {
    if (config.provider === "local") {
        const cached = readCachedStats(slug);
        return { views: cached?.views ?? 0, likes: cached?.likes ?? 0 };
    }

    const key = normalizePostKey(slug);

    if (config.provider === "custom") {
        const url = `${config.apiBaseUrl}/api/stats/${encodeURIComponent(key)}`;
        const { data } = await fetchJsonWithTimeout<Partial<PostStats>>(url, {
            method: "GET",
            cache: "no-store",
        });
        return {
            views: Math.max(0, Math.floor(Number(data?.views ?? 0))),
            likes: Math.max(0, Math.floor(Number(data?.likes ?? 0))),
        };
    }

    const [views, likes] = await Promise.all([
        abacusRequest("get", config.namespace, `v-${key}`),
        abacusRequest("get", config.namespace, `l-${key}`),
    ]);
    return { views, likes };
}

async function fetchBatchStatsCustom(
    slugs: string[],
    config: RuntimeConfig,
): Promise<Map<string, PostStats>> {
    const result = new Map<string, PostStats>();
    if (slugs.length === 0) return result;

    const slugByKey = new Map<string, string>();
    const keys: string[] = [];
    for (const slug of slugs) {
        const key = normalizePostKey(slug);
        slugByKey.set(key, slug);
        keys.push(key);
    }

    const url = `${config.apiBaseUrl}/api/stats?slugs=${encodeURIComponent(keys.join(","))}`;
    const { data } = await fetchJsonWithTimeout<{
        items?: Record<string, Partial<PostStats>>;
    }>(url, {
        method: "GET",
        cache: "no-store",
    });

    const items = data?.items ?? {};
    for (const [key, slug] of slugByKey.entries()) {
        const item = items[key];
        if (item) {
            result.set(slug, {
                views: Math.max(0, Math.floor(Number(item.views ?? 0))),
                likes: Math.max(0, Math.floor(Number(item.likes ?? 0))),
            });
        } else {
            result.set(slug, { views: 0, likes: 0 });
        }
    }
    return result;
}

async function recordViewOnProvider(
    slug: string,
    config: RuntimeConfig,
): Promise<PostStats> {
    const fallback = readCachedStats(slug) ?? { views: 0, likes: 0 };

    if (config.provider === "local") {
        return { views: fallback.views + 1, likes: fallback.likes };
    }

    const key = normalizePostKey(slug);

    if (config.provider === "custom") {
        const url = `${config.apiBaseUrl}/api/stats/${encodeURIComponent(key)}/view`;
        const { data } = await fetchJsonWithTimeout<Partial<PostStats>>(url, {
            method: "POST",
        });
        return {
            views: Math.max(0, Math.floor(Number(data?.views ?? fallback.views + 1))),
            likes: Math.max(0, Math.floor(Number(data?.likes ?? fallback.likes))),
        };
    }

    const [views, likes] = await Promise.all([
        abacusRequest("hit", config.namespace, `v-${key}`),
        abacusRequest("get", config.namespace, `l-${key}`),
    ]);
    return { views, likes };
}

async function mutateLikeOnProvider(
    slug: string,
    action: "like" | "unlike",
    config: RuntimeConfig,
): Promise<PostStats> {
    const current = readCachedStats(slug) ?? { views: 0, likes: 0 };

    if (config.provider === "local") {
        return {
            views: current.views,
            likes: Math.max(0, current.likes + (action === "like" ? 1 : -1)),
        };
    }

    const key = normalizePostKey(slug);

    if (config.provider === "custom") {
        const url = `${config.apiBaseUrl}/api/stats/${encodeURIComponent(key)}/like`;
        const { data } = await fetchJsonWithTimeout<Partial<PostStats>>(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action }),
        });
        return {
            views: Math.max(0, Math.floor(Number(data?.views ?? current.views))),
            likes: Math.max(
                0,
                Math.floor(
                    Number(data?.likes ?? Math.max(0, current.likes + (action === "like" ? 1 : -1))),
                ),
            ),
        };
    }

    const likes = await abacusRequest("hit", config.namespace, `l-${key}`);
    return { views: current.views, likes };
}

function escapeAttrValue(value: string): string {
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(value);
    }
    return value.replace(/["\\]/g, "\\$&");
}

function syncSlugToDom(slug: string, stats: PostStats): void {
    const escaped = escapeAttrValue(slug);
    const liked = isPostLiked(slug);
    const viewsText = formatCount(stats.views);
    const likesText = formatCount(stats.likes);

    document
        .querySelectorAll<HTMLElement>(`[data-post-views-slug="${escaped}"]`)
        .forEach((el) => {
            el.textContent = viewsText;
            el.dataset.loaded = "true";
        });

    document
        .querySelectorAll<HTMLElement>(`[data-post-likes-slug="${escaped}"]`)
        .forEach((el) => {
            el.textContent = likesText;
            el.dataset.loaded = "true";
        });

    document
        .querySelectorAll<HTMLButtonElement>(`[data-post-like-btn][data-post-slug="${escaped}"]`)
        .forEach((btn) => {
            btn.setAttribute("aria-pressed", liked ? "true" : "false");
            btn.classList.toggle("is-liked", liked);

            const labelEl = btn.querySelector<HTMLElement>("[data-post-like-label]");
            if (labelEl) {
                const nextLabel = liked ? btn.dataset.labelLiked : btn.dataset.labelLike;
                if (nextLabel) labelEl.textContent = nextLabel;
            }
        });
}

function announceFeedback(slug: string, key: "thanks" | "already" | "cancelled"): void {
    const escaped = escapeAttrValue(slug);
    document
        .querySelectorAll<HTMLElement>(`[data-post-like-status="${escaped}"]`)
        .forEach((statusEl) => {
            const msg =
                key === "thanks"
                    ? statusEl.dataset.msgThanks
                    : key === "already"
                        ? statusEl.dataset.msgAlready
                        : statusEl.dataset.msgCancelled;
            if (msg) {
                statusEl.textContent = msg;
                statusEl.classList.add("is-highlighted");
            }
        });
}

function triggerLikeAnimation(slug: string): void {
    const escaped = escapeAttrValue(slug);
    document
        .querySelectorAll<HTMLButtonElement>(`[data-post-like-btn][data-post-slug="${escaped}"]`)
        .forEach((btn) => {
            btn.classList.remove("just-liked");
            void btn.offsetWidth;
            btn.classList.add("just-liked");
            window.setTimeout(() => {
                btn.classList.remove("just-liked");
            }, 650);
        });
}

async function getPostStats(
    slug: string,
    config: RuntimeConfig,
    forceRefresh = false,
): Promise<PostStats> {
    const cached = readCachedStats(slug);
    if (cached && !forceRefresh && Date.now() - cached.updatedAt < CACHE_TTL_MS) {
        return cached;
    }

    const existing = inFlightFetches.get(slug);
    if (existing) return existing;

    const promise = (async () => {
        try {
            const fresh = await fetchStatsFromProvider(slug, config);
            return writeCachedStats(slug, fresh);
        } catch {
            return cached ?? { views: 0, likes: 0 };
        } finally {
            inFlightFetches.delete(slug);
        }
    })();

    inFlightFetches.set(slug, promise);
    return promise;
}

async function handleLikeClick(btn: HTMLButtonElement): Promise<void> {
    const slug = btn.dataset.postSlug;
    if (!slug || pendingLikeSlugs.has(slug)) return;

    const config = getRuntimeConfig();
    if (!config.enable) return;

    const alreadyLiked = isPostLiked(slug);

    // Abacus 公共免费接口仅支持递增不支持无鉴权递减，已赞时给出温和反馈不伪造扣减
    if (alreadyLiked && config.provider === "abacus") {
        triggerLikeAnimation(slug);
        announceFeedback(slug, "already");
        return;
    }

    pendingLikeSlugs.add(slug);
    const nextAction: "like" | "unlike" = alreadyLiked ? "unlike" : "like";
    const current = readCachedStats(slug) ?? { views: 0, likes: 0 };
    const optimistic: PostStats = {
        views: current.views,
        likes: Math.max(0, current.likes + (nextAction === "like" ? 1 : -1)),
    };

    // 乐观更新，点击零延迟反馈
    setPostLiked(slug, nextAction === "like");
    writeCachedStats(slug, optimistic);
    syncSlugToDom(slug, optimistic);
    if (nextAction === "like") {
        triggerLikeAnimation(slug);
        announceFeedback(slug, "thanks");
    } else {
        announceFeedback(slug, "cancelled");
    }

    try {
        const updated = await mutateLikeOnProvider(slug, nextAction, config);
        const merged: PostStats = {
            views: Math.max(updated.views, optimistic.views),
            likes: updated.likes,
        };
        writeCachedStats(slug, merged);
        syncSlugToDom(slug, merged);
    } catch {
        // 网络异常时保留本地乐观结果，确保无登录点赞依然有完整反馈
    } finally {
        pendingLikeSlugs.delete(slug);
    }
}

function bindGlobalLikeClick(): void {
    if (globalClickBound) return;
    globalClickBound = true;

    document.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        const btn = target?.closest<HTMLButtonElement>("[data-post-like-btn]");
        if (!btn) return;
        event.preventDefault();
        void handleLikeClick(btn);
    });
}

async function hydratePostDetail(config: RuntimeConfig): Promise<void> {
    const detailRoot = document.querySelector<HTMLElement>("[data-post-detail-stats]");
    const slug = detailRoot?.dataset.postDetailStats;
    if (!detailRoot || !slug) return;

    // 先回填缓存，避免白屏闪烁
    const cached = readCachedStats(slug);
    if (cached) {
        syncSlugToDom(slug, cached);
    } else {
        syncSlugToDom(slug, { views: 0, likes: 0 });
    }

    if (!hasViewedInSession(slug)) {
        markViewedInSession(slug);
        try {
            const updated = await recordViewOnProvider(slug, config);
            writeCachedStats(slug, updated);
            syncSlugToDom(slug, updated);
            return;
        } catch {
            const fallback: PostStats = {
                views: (cached?.views ?? 0) + 1,
                likes: cached?.likes ?? 0,
            };
            writeCachedStats(slug, fallback);
            syncSlugToDom(slug, fallback);
            return;
        }
    }

    const latest = await getPostStats(slug, config, true);
    syncSlugToDom(slug, latest);
}

async function hydratePostCards(config: RuntimeConfig): Promise<void> {
    if (cardObserver) {
        cardObserver.disconnect();
        cardObserver = null;
    }

    const cards = Array.from(
        document.querySelectorAll<HTMLElement>("[data-post-card-stats]"),
    );
    if (cards.length === 0) return;

    const uniqueSlugs: string[] = [];
    const seen = new Set<string>();
    for (const card of cards) {
        const slug = card.dataset.postCardStats;
        if (!slug) continue;
        const cached = readCachedStats(slug);
        if (cached) {
            syncSlugToDom(slug, cached);
        }
        if (!seen.has(slug)) {
            seen.add(slug);
            uniqueSlugs.push(slug);
        }
    }

    if (config.provider === "local") {
        for (const slug of uniqueSlugs) {
            const cached = readCachedStats(slug) ?? { views: 0, likes: 0 };
            syncSlugToDom(slug, cached);
        }
        return;
    }

    // 自建后端支持单次批量拉取全部卡片计数
    if (config.provider === "custom") {
        const staleSlugs = uniqueSlugs.filter((slug) => {
            const cached = readCachedStats(slug);
            return !cached || Date.now() - cached.updatedAt >= CACHE_TTL_MS;
        });
        if (staleSlugs.length === 0) return;

        try {
            const batchMap = await fetchBatchStatsCustom(staleSlugs, config);
            for (const [slug, stats] of batchMap.entries()) {
                writeCachedStats(slug, stats);
                syncSlugToDom(slug, stats);
            }
        } catch {
            for (const slug of staleSlugs) {
                const fallback = readCachedStats(slug) ?? { views: 0, likes: 0 };
                syncSlugToDom(slug, fallback);
            }
        }
        return;
    }

    // Abacus 公共 API：按可见区域懒加载 + 并发限流，避免触发速率限制
    const loadCardSlug = (slug: string) => {
        void getPostStats(slug, config).then((stats) => {
            syncSlugToDom(slug, stats);
        });
    };

    if (typeof IntersectionObserver === "undefined") {
        uniqueSlugs.forEach(loadCardSlug);
        return;
    }

    const scheduled = new Set<string>();
    cardObserver = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const el = entry.target as HTMLElement;
                const slug = el.dataset.postCardStats;
                cardObserver?.unobserve(el);
                if (slug && !scheduled.has(slug)) {
                    scheduled.add(slug);
                    loadCardSlug(slug);
                }
            }
        },
        { rootMargin: "220px 0px" },
    );

    cards.forEach((card) => cardObserver?.observe(card));
}

export function initPostInteraction(): void {
    if (typeof window === "undefined") return;

    const config = getRuntimeConfig();
    if (!config.enable) return;

    bindGlobalLikeClick();
    void hydratePostDetail(config);
    void hydratePostCards(config);
}
