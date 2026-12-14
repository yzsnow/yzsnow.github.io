import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";
import MarkdownIt from "markdown-it";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const POSTS_DIR = path.join(ROOT_DIR, "src", "content", "posts");
const ABOUT_PATH = path.join(ROOT_DIR, "src", "content", "about.md");
const CONFIG_PATH = path.join(ROOT_DIR, "twilight.config.yaml");
const IMAGES_DIR = path.join(ROOT_DIR, "public", "assets", "images");
const UI_PATH = path.join(__dirname, "studio-ui.html");

const PORT = Number(process.env.STUDIO_PORT || 4322);
const HOST = "127.0.0.1";
const md = new MarkdownIt({ html: true, linkify: true, typographer: true });

function ensureInside(baseDir, targetPath) {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    if (
        resolvedTarget !== resolvedBase &&
        !resolvedTarget.startsWith(resolvedBase + path.sep)
    ) {
        throw new Error("Invalid path outside allowed directory");
    }
    return resolvedTarget;
}

function sendJson(res, status, payload) {
    res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(payload));
}

function readRequestBody(req, limitBytes = 25 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > limitBytes) {
                reject(new Error("Payload too large"));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", reject);
    });
}

function parseFrontmatter(raw) {
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!match) {
        return { data: {}, body: raw };
    }
    let data = {};
    try {
        data = yaml.load(match[1]) || {};
    } catch {
        data = {};
    }
    return { data, body: match[2] };
}

function formatDate(value) {
    if (!value) {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, "0");
        const d = String(now.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.toISOString().slice(0, 10);
    }
    return String(value).slice(0, 10);
}

function buildMarkdownFile(meta, body) {
    const fm = {
        title: String(meta.title || "未命名文章").trim(),
        published: formatDate(meta.published),
        description: String(meta.description || "").trim(),
        tags: Array.isArray(meta.tags)
            ? meta.tags.map((t) => String(t).trim()).filter(Boolean)
            : String(meta.tags || "")
                  .split(/[,，]/)
                  .map((t) => t.trim())
                  .filter(Boolean),
        category: String(meta.category || "").trim(),
        pinned: Boolean(meta.pinned),
        draft: Boolean(meta.draft),
    };
    if (meta.cover && String(meta.cover).trim()) {
        fm.cover = String(meta.cover).trim();
    }
    if (meta.updated && String(meta.updated).trim()) {
        fm.updated = formatDate(meta.updated);
    }

    const yamlBlock = yaml.dump(fm, {
        lineWidth: -1,
        quotingType: '"',
        forceQuotes: false,
    }).trim();

    return `---\n${yamlBlock}\n---\n\n${String(body || "").trimStart()}`;
}

function walkPosts(dir, baseRel = "") {
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const results = [];
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const relPath = baseRel ? `${baseRel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            results.push(...walkPosts(fullPath, relPath));
        } else if (/\.(md|mdx)$/i.test(entry.name)) {
            const raw = fs.readFileSync(fullPath, "utf-8");
            const { data, body } = parseFrontmatter(raw);
            const stat = fs.statSync(fullPath);
            results.push({
                slug: relPath.replace(/\\/g, "/"),
                title: data.title || entry.name.replace(/\.(md|mdx)$/i, ""),
                published: formatDate(data.published),
                updated: data.updated ? formatDate(data.updated) : "",
                description: data.description || "",
                category: data.category || "",
                tags: Array.isArray(data.tags) ? data.tags : [],
                cover: data.cover || "",
                pinned: Boolean(data.pinned),
                draft: Boolean(data.draft),
                words: body.replace(/\s+/g, "").length,
                mtime: stat.mtimeMs,
            });
        }
    }
    return results.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return String(b.published).localeCompare(String(a.published));
    });
}

function runExec(cmd, args, cwd = ROOT_DIR) {
    return new Promise((resolve) => {
        execFile(
            cmd,
            args,
            {
                cwd,
                windowsHide: true,
                maxBuffer: 10 * 1024 * 1024,
                env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" },
            },
            (err, stdout, stderr) => {
                resolve({
                    ok: !err,
                    code: err ? (err.code ?? 1) : 0,
                    stdout: String(stdout || ""),
                    stderr: String(stderr || ""),
                });
            },
        );
    });
}

function runCommandShell(commandLine) {
    return new Promise((resolve) => {
        const child = spawn(commandLine, {
            cwd: ROOT_DIR,
            shell: true,
            windowsHide: true,
            env: {
                ...process.env,
                GITHUB_ACTIONS: "true",
                ASTRO_TELEMETRY_DISABLED: "1",
            },
        });
        let output = "";
        child.stdout.on("data", (d) => (output += d.toString()));
        child.stderr.on("data", (d) => (output += d.toString()));
        child.on("close", (code) => {
            resolve({ ok: code === 0, code: code ?? 1, output });
        });
        child.on("error", (err) => {
            resolve({ ok: false, code: 1, output: err.message });
        });
    });
}

function sanitizeSlug(input) {
    const clean = String(input || "")
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\/+/, "")
        .replace(/\.\.+/g, "");
    if (!clean) return "";
    return /\.(md|mdx)$/i.test(clean) ? clean : `${clean}.md`;
}

async function handleApi(req, res, urlObj) {
    const pathname = urlObj.pathname;
    const method = req.method || "GET";

    // 1. 获取文章列表
    if (pathname === "/api/posts" && method === "GET") {
        const posts = walkPosts(POSTS_DIR);
        return sendJson(res, 200, { ok: true, posts });
    }

    // 2. 读取单篇文章
    if (pathname === "/api/post" && method === "GET") {
        const slug = sanitizeSlug(urlObj.searchParams.get("slug"));
        if (!slug) return sendJson(res, 400, { ok: false, error: "缺少 slug 参数" });
        const fullPath = ensureInside(POSTS_DIR, path.join(POSTS_DIR, slug));
        if (!fs.existsSync(fullPath)) {
            return sendJson(res, 404, { ok: false, error: "文章不存在" });
        }
        const raw = fs.readFileSync(fullPath, "utf-8");
        const { data, body } = parseFrontmatter(raw);
        return sendJson(res, 200, {
            ok: true,
            post: {
                slug,
                title: data.title || "",
                published: formatDate(data.published),
                updated: data.updated ? formatDate(data.updated) : "",
                description: data.description || "",
                category: data.category || "",
                tags: Array.isArray(data.tags) ? data.tags : [],
                cover: data.cover || "",
                pinned: Boolean(data.pinned),
                draft: Boolean(data.draft),
                body,
            },
        });
    }

    // 3. 新建或保存文章
    if (pathname === "/api/post" && method === "POST") {
        const rawBody = await readRequestBody(req);
        const payload = JSON.parse(rawBody.toString("utf-8"));
        const slug = sanitizeSlug(payload.slug || payload.title);
        if (!slug) return sendJson(res, 400, { ok: false, error: "请填写有效的文件名或标题" });

        const targetPath = ensureInside(POSTS_DIR, path.join(POSTS_DIR, slug));
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });

        // 如果重命名了旧文章
        if (payload.originalSlug && payload.originalSlug !== slug) {
            const oldSlug = sanitizeSlug(payload.originalSlug);
            if (oldSlug) {
                const oldPath = ensureInside(POSTS_DIR, path.join(POSTS_DIR, oldSlug));
                if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
            }
        }

        const content = buildMarkdownFile(payload, payload.body || "");
        fs.writeFileSync(targetPath, content, "utf-8");
        return sendJson(res, 200, { ok: true, slug });
    }

    // 4. 删除文章
    if (pathname === "/api/post" && method === "DELETE") {
        const slug = sanitizeSlug(urlObj.searchParams.get("slug"));
        if (!slug) return sendJson(res, 400, { ok: false, error: "缺少 slug 参数" });
        const fullPath = ensureInside(POSTS_DIR, path.join(POSTS_DIR, slug));
        if (fs.existsSync(fullPath)) {
            fs.unlinkSync(fullPath);
        }
        return sendJson(res, 200, { ok: true });
    }

    // 5. Markdown 实时预览渲染
    if (pathname === "/api/render" && method === "POST") {
        const rawBody = await readRequestBody(req);
        const { markdown = "" } = JSON.parse(rawBody.toString("utf-8"));
        return sendJson(res, 200, { ok: true, html: md.render(markdown) });
    }

    // 6. 图片上传（Base64 -> public/assets/images/uploads/）
    if (pathname === "/api/upload-image" && method === "POST") {
        const rawBody = await readRequestBody(req);
        const { filename = "image.png", dataUrl = "" } = JSON.parse(
            rawBody.toString("utf-8"),
        );
        const match = dataUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (!match) {
            return sendJson(res, 400, { ok: false, error: "无效的图片数据" });
        }
        const ext = path.extname(filename) || `.${match[1].replace("jpeg", "jpg")}`;
        const safeBase = path
            .basename(filename, path.extname(filename))
            .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, "-")
            .slice(0, 40) || "img";
        const finalName = `${Date.now()}-${safeBase}${ext}`;
        const uploadDir = path.join(IMAGES_DIR, "uploads");
        fs.mkdirSync(uploadDir, { recursive: true });
        const dest = ensureInside(uploadDir, path.join(uploadDir, finalName));
        fs.writeFileSync(dest, Buffer.from(match[2], "base64"));
        return sendJson(res, 200, {
            ok: true,
            url: `/assets/images/uploads/${finalName}`,
            markdown: `![${safeBase}](/assets/images/uploads/${finalName})`,
        });
    }

    // 7. 读取与保存站点配置 & 关于页
    if (pathname === "/api/settings" && method === "GET") {
        const rawYaml = fs.readFileSync(CONFIG_PATH, "utf-8");
        const cfg = yaml.load(rawYaml) || {};
        const aboutRaw = fs.existsSync(ABOUT_PATH)
            ? fs.readFileSync(ABOUT_PATH, "utf-8")
            : "";
        return sendJson(res, 200, {
            ok: true,
            settings: {
                siteTitle: cfg.site?.title || "",
                siteSubtitle: cfg.site?.subtitle || "",
                siteURL: cfg.site?.siteURL || "",
                hue: cfg.site?.themeColor?.hue ?? 250,
                defaultTheme: cfg.site?.defaultTheme || "dark",
                wallpaperMode: cfg.site?.wallpaper?.mode || "banner",
                profileName: cfg.profile?.name || "",
                profileBio: cfg.profile?.bio || "",
                announcementTitle: cfg.announcement?.title || "",
                announcementContent: cfg.announcement?.content || "",
                siteStartDate: cfg.footer?.siteStartDate || "",
                giscusEnable: Boolean(cfg.post?.comment?.enable),
                giscusRepo: cfg.post?.comment?.giscus?.repo || "",
                giscusRepoId: cfg.post?.comment?.giscus?.repoId || "",
                giscusCategory: cfg.post?.comment?.giscus?.category || "Announcements",
                giscusCategoryId: cfg.post?.comment?.giscus?.categoryId || "",
                aboutMarkdown: aboutRaw,
            },
        });
    }

    if (pathname === "/api/settings" && method === "POST") {
        const rawBody = await readRequestBody(req);
        const s = JSON.parse(rawBody.toString("utf-8"));
        const rawYaml = fs.readFileSync(CONFIG_PATH, "utf-8");
        const cfg = yaml.load(rawYaml) || {};

        cfg.site = cfg.site || {};
        cfg.site.title = String(s.siteTitle ?? cfg.site.title);
        cfg.site.subtitle = String(s.siteSubtitle ?? cfg.site.subtitle);
        cfg.site.siteURL = String(s.siteURL ?? cfg.site.siteURL);
        cfg.site.themeColor = cfg.site.themeColor || {};
        cfg.site.themeColor.hue = Number(s.hue ?? cfg.site.themeColor.hue ?? 250);
        cfg.site.defaultTheme = s.defaultTheme || cfg.site.defaultTheme;
        cfg.site.wallpaper = cfg.site.wallpaper || {};
        cfg.site.wallpaper.mode = s.wallpaperMode || cfg.site.wallpaper.mode;

        cfg.profile = cfg.profile || {};
        cfg.profile.name = String(s.profileName ?? cfg.profile.name);
        cfg.profile.bio = String(s.profileBio ?? cfg.profile.bio);

        cfg.announcement = cfg.announcement || {};
        cfg.announcement.title = String(s.announcementTitle ?? cfg.announcement.title);
        cfg.announcement.content = String(s.announcementContent ?? cfg.announcement.content);

        cfg.footer = cfg.footer || {};
        cfg.footer.siteStartDate = String(s.siteStartDate ?? cfg.footer.siteStartDate ?? "");

        cfg.post = cfg.post || {};
        cfg.post.comment = cfg.post.comment || {};
        cfg.post.comment.enable = Boolean(s.giscusEnable);
        cfg.post.comment.provider = "giscus";
        cfg.post.comment.giscus = {
            ...(cfg.post.comment.giscus || {}),
            repo: String(s.giscusRepo || ""),
            repoId: String(s.giscusRepoId || ""),
            category: String(s.giscusCategory || "Announcements"),
            categoryId: String(s.giscusCategoryId || ""),
        };

        const dumped = yaml.dump(cfg, { indent: 4, lineWidth: -1, noRefs: true });
        fs.writeFileSync(CONFIG_PATH, dumped, "utf-8");

        if (typeof s.aboutMarkdown === "string") {
            fs.writeFileSync(ABOUT_PATH, s.aboutMarkdown, "utf-8");
        }
        return sendJson(res, 200, { ok: true });
    }

    // 8. Git 状态与远程信息
    if (pathname === "/api/git/status" && method === "GET") {
        const [branchRes, statusRes, remoteRes, logRes] = await Promise.all([
            runExec("git", ["branch", "--show-current"]),
            runExec("git", ["status", "--short"]),
            runExec("git", ["remote", "get-url", "origin"]),
            runExec("git", ["log", "-n", "5", "--oneline"]),
        ]);
        const changes = statusRes.stdout
            .split(/\r?\n/)
            .map((l) => l.trimEnd())
            .filter(Boolean);
        return sendJson(res, 200, {
            ok: true,
            branch: branchRes.stdout.trim() || "main",
            remote: remoteRes.stdout.trim(),
            changes,
            recentCommits: logRes.stdout
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean),
        });
    }

    // 9. 一键本地构建验证
    if (pathname === "/api/build" && method === "POST") {
        const result = await runCommandShell("pnpm build");
        return sendJson(res, result.ok ? 200 : 500, result);
    }

    // 10. 一键提交并推送到 GitHub Pages
    if (pathname === "/api/publish" && method === "POST") {
        const rawBody = await readRequestBody(req);
        const { message = "", skipBuild = false } = JSON.parse(
            rawBody.toString("utf-8") || "{}",
        );
        const logs = [];

        if (!skipBuild) {
            logs.push("▶ 正在执行静态构建验证 (pnpm build)...");
            const buildRes = await runCommandShell("pnpm build");
            logs.push(buildRes.output.slice(-1500));
            if (!buildRes.ok) {
                return sendJson(res, 500, {
                    ok: false,
                    step: "build",
                    error: "本地构建失败，已中止推送",
                    logs: logs.join("\n"),
                });
            }
            logs.push("✅ 构建通过");
        }

        const addRes = await runExec("git", ["add", "-A"]);
        if (!addRes.ok) {
            return sendJson(res, 500, {
                ok: false,
                step: "git-add",
                error: addRes.stderr || "git add 失败",
                logs: logs.join("\n"),
            });
        }

        const commitMsg =
            String(message || "").trim() ||
            `docs: update blog (${formatDate(new Date())})`;

        const statusCheck = await runExec("git", ["status", "--porcelain"]);
        if (statusCheck.stdout.trim().length > 0) {
            const commitRes = await runExec("git", ["commit", "-m", commitMsg]);
            logs.push(`▶ git commit: ${commitRes.stdout.trim() || commitRes.stderr.trim()}`);
            if (!commitRes.ok) {
                return sendJson(res, 500, {
                    ok: false,
                    step: "git-commit",
                    error: commitRes.stderr || commitRes.stdout || "git commit 失败",
                    logs: logs.join("\n"),
                });
            }
        } else {
            logs.push("ℹ 工作区无新增变更，将直接推送现有提交");
        }

        const pushRes = await runExec("git", ["push", "-u", "origin", "main"]);
        logs.push(`▶ git push:\n${pushRes.stdout}\n${pushRes.stderr}`.trim());
        if (!pushRes.ok) {
            return sendJson(res, 500, {
                ok: false,
                step: "git-push",
                error: pushRes.stderr || "git push 失败",
                logs: logs.join("\n"),
            });
        }

        return sendJson(res, 200, {
            ok: true,
            message: "已成功推送到 GitHub，GitHub Actions 正在自动构建部署！",
            logs: logs.join("\n"),
        });
    }

    return sendJson(res, 404, { ok: false, error: "API Not Found" });
}

const server = http.createServer(async (req, res) => {
    try {
        const urlObj = new URL(req.url || "/", `http://${HOST}:${PORT}`);
        if (urlObj.pathname.startsWith("/api/")) {
            await handleApi(req, res, urlObj);
            return;
        }

        // 提供 public 静态图片预览（让编辑器预览能正常显示 /assets/...）
        if (urlObj.pathname.startsWith("/assets/")) {
            const filePath = ensureInside(
                path.join(ROOT_DIR, "public"),
                path.join(ROOT_DIR, "public", urlObj.pathname),
            );
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
                const ext = path.extname(filePath).toLowerCase();
                const mimeMap = {
                    ".png": "image/png",
                    ".jpg": "image/jpeg",
                    ".jpeg": "image/jpeg",
                    ".webp": "image/webp",
                    ".gif": "image/gif",
                    ".svg": "image/svg+xml",
                };
                res.writeHead(200, {
                    "Content-Type": mimeMap[ext] || "application/octet-stream",
                });
                fs.createReadStream(filePath).pipe(res);
                return;
            }
        }

        // 返回单页管理面板 HTML
        const html = fs.readFileSync(UI_PATH, "utf-8");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
    } catch (err) {
        sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
});

server.listen(PORT, HOST, () => {
    console.log(`\n✨ Twilight Studio 博客管理与推送面板已启动！`);
    console.log(`👉 打开浏览器访问: http://${HOST}:${PORT}\n`);
});
