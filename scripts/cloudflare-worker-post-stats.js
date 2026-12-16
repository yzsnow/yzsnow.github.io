/**
 * Twilight 博客文章浏览量 & 免登录点赞 Cloudflare Worker + KV 自建后端模板
 *
 * 部署步骤（免费套餐即可，每天 100,000 次请求）：
 * 1. 登录 Cloudflare Dashboard -> Workers & Pages -> Create Worker
 * 2. 创建一个 KV Namespace（例如命名为 POST_STATS），并在 Worker 设置 -> Variables and Secrets 中绑定变量名为 `POST_STATS`
 * 3. 可选：添加环境变量 `ALLOWED_ORIGIN`（如 `https://yzsnow.github.io`，不填则默认允许 `*`）
 * 4. 将本文件代码粘贴到 Worker 中并部署，拿到类似 `https://blog-stats.your-name.workers.dev` 的域名
 * 5. 在项目根目录 `twilight.config.yaml` 中修改：
 *    post:
 *      interaction:
 *        enable: true
 *        provider: custom
 *        apiBaseUrl: 'https://blog-stats.your-name.workers.dev'
 *        showOnCard: true
 */

const SLUG_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

function buildCorsHeaders(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || "*";
    const requestOrigin = request.headers.get("Origin");
    const originHeader =
        allowedOrigin === "*"
            ? "*"
            : requestOrigin === allowedOrigin
                ? requestOrigin
                : allowedOrigin;

    return {
        "Access-Control-Allow-Origin": originHeader,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8",
    };
}

function jsonResponse(data, status, headers) {
    return new Response(JSON.stringify(data), { status, headers });
}

async function readStats(kv, slug) {
    const raw = await kv.get(`post:${slug}`, "json");
    if (!raw || typeof raw !== "object") {
        return { views: 0, likes: 0 };
    }
    return {
        views: Math.max(0, Math.floor(Number(raw.views) || 0)),
        likes: Math.max(0, Math.floor(Number(raw.likes) || 0)),
    };
}

async function writeStats(kv, slug, stats) {
    const next = {
        views: Math.max(0, Math.floor(stats.views)),
        likes: Math.max(0, Math.floor(stats.likes)),
    };
    await kv.put(`post:${slug}`, JSON.stringify(next));
    return next;
}

export default {
    async fetch(request, env) {
        const headers = buildCorsHeaders(request, env);

        if (request.method === "OPTIONS") {
            return new Response(null, { status: 204, headers });
        }

        const kv = env.POST_STATS;
        if (!kv) {
            return jsonResponse({ error: "POST_STATS KV namespace is not bound" }, 500, headers);
        }

        const url = new URL(request.url);
        const path = url.pathname.replace(/\/+$/, "");

        // 批量查询：GET /api/stats?slugs=slug1,slug2
        if (request.method === "GET" && path === "/api/stats") {
            const rawSlugs = (url.searchParams.get("slugs") || "")
                .split(",")
                .map((s) => s.trim())
                .filter((s) => SLUG_PATTERN.test(s))
                .slice(0, 50);

            const entries = await Promise.all(
                rawSlugs.map(async (slug) => [slug, await readStats(kv, slug)]),
            );
            return jsonResponse({ items: Object.fromEntries(entries) }, 200, headers);
        }

        // 单篇查询 / 计数：/api/stats/:slug[/view|/like]
        const match = path.match(/^\/api\/stats\/([a-zA-Z0-9_-]{1,80})(?:\/(view|like))?$/);
        if (!match) {
            return jsonResponse({ error: "Not Found" }, 404, headers);
        }

        const [, slug, action] = match;

        if (request.method === "GET" && !action) {
            const stats = await readStats(kv, slug);
            return jsonResponse(stats, 200, headers);
        }

        if (request.method === "POST" && action === "view") {
            const current = await readStats(kv, slug);
            const updated = await writeStats(kv, slug, {
                views: current.views + 1,
                likes: current.likes,
            });
            return jsonResponse(updated, 200, headers);
        }

        if (request.method === "POST" && action === "like") {
            let body = {};
            try {
                body = await request.json();
            } catch {
                body = {};
            }
            const delta = body?.action === "unlike" ? -1 : 1;
            const current = await readStats(kv, slug);
            const updated = await writeStats(kv, slug, {
                views: current.views,
                likes: Math.max(0, current.likes + delta),
            });
            return jsonResponse(updated, 200, headers);
        }

        return jsonResponse({ error: "Method Not Allowed" }, 405, headers);
    },
};
