use base64::Engine;
use chrono::Local;
use pulldown_cmark::{html, Event, Options, Parser, Tag};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use serde_yaml::{Mapping, Value};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Manager, RunEvent, State};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct AppState {
    workspace: Mutex<PathBuf>,
    dev_server: Mutex<Option<Child>>,
}

#[derive(Serialize, Deserialize, Default)]
struct SavedConfig {
    workspace: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceInfo {
    path: String,
    valid: bool,
    posts_dir: String,
    config_path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PostSummary {
    slug: String,
    title: String,
    published: String,
    updated: String,
    description: String,
    category: String,
    tags: Vec<String>,
    cover: String,
    pinned: bool,
    draft: bool,
    order: Option<i64>,
    words: usize,
    mtime: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PostDetail {
    slug: String,
    title: String,
    published: String,
    updated: String,
    description: String,
    category: String,
    tags: Vec<String>,
    cover: String,
    pinned: bool,
    draft: bool,
    order: Option<i64>,
    body: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavePostPayload {
    original_slug: Option<String>,
    slug: Option<String>,
    title: String,
    published: Option<String>,
    updated: Option<String>,
    description: Option<String>,
    category: Option<String>,
    tags: Option<String>,
    cover: Option<String>,
    pinned: Option<bool>,
    draft: Option<bool>,
    order: Option<i64>,
    body: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UploadResult {
    url: String,
    markdown: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportedMarkdown {
    file_name: String,
    slug: String,
    title: String,
    published: String,
    description: String,
    category: String,
    tags: Vec<String>,
    cover: String,
    pinned: bool,
    draft: bool,
    body: String,
    copied_images: usize,
    missing_images: Vec<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SiteSettings {
    site_title: String,
    site_subtitle: String,
    #[serde(rename = "siteURL")]
    site_url: String,
    hue: i64,
    default_theme: String,
    wallpaper_mode: String,
    profile_name: String,
    profile_bio: String,
    announcement_title: String,
    announcement_content: String,
    site_start_date: String,
    giscus_enable: bool,
    giscus_repo: String,
    giscus_repo_id: String,
    giscus_category: String,
    giscus_category_id: String,
    about_markdown: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitStatus {
    branch: String,
    remote: String,
    changes: Vec<String>,
    recent_commits: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CommandResult {
    ok: bool,
    code: i32,
    output: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublishResult {
    ok: bool,
    step: String,
    message: String,
    logs: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DevServerStatus {
    running: bool,
    ready: bool,
    url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ContentItem {
    id: String,
    data: JsonValue,
}

fn config_file_path() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        PathBuf::from(appdata)
            .join("TwilightStudio")
            .join("config.json")
    } else if let Ok(exe) = std::env::current_exe() {
        exe.parent()
            .unwrap_or_else(|| Path::new("."))
            .join("twilight-studio-config.json")
    } else {
        PathBuf::from("twilight-studio-config.json")
    }
}

fn is_valid_blog_dir(dir: &Path) -> bool {
    dir.join("twilight.config.yaml").is_file()
        || dir.join("src").join("content").join("posts").is_dir()
}

fn save_workspace_config(dir: &Path) {
    let cfg_path = config_file_path();
    if let Some(parent) = cfg_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let cfg = SavedConfig {
        workspace: Some(dir.to_string_lossy().to_string()),
    };
    if let Ok(json) = serde_json::to_string_pretty(&cfg) {
        let _ = fs::write(cfg_path, json);
    }
}

fn detect_initial_workspace() -> PathBuf {
    let cfg_path = config_file_path();
    if let Ok(raw) = fs::read_to_string(&cfg_path) {
        if let Ok(cfg) = serde_json::from_str::<SavedConfig>(&raw) {
            if let Some(saved) = cfg.workspace {
                let p = PathBuf::from(saved);
                if is_valid_blog_dir(&p) {
                    return p;
                }
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent();
        while let Some(dir) = cur {
            if is_valid_blog_dir(dir) {
                return dir.to_path_buf();
            }
            cur = dir.parent();
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        let mut cur: Option<&Path> = Some(cwd.as_path());
        while let Some(dir) = cur {
            if is_valid_blog_dir(dir) {
                return dir.to_path_buf();
            }
            cur = dir.parent();
        }
    }

    let fallback = PathBuf::from(r"d:\CODE\blog\Twilight");
    if is_valid_blog_dir(&fallback) {
        return fallback;
    }

    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

fn build_workspace_info(dir: &Path) -> WorkspaceInfo {
    WorkspaceInfo {
        path: dir.to_string_lossy().to_string(),
        valid: is_valid_blog_dir(dir),
        posts_dir: dir
            .join("src")
            .join("content")
            .join("posts")
            .to_string_lossy()
            .to_string(),
        config_path: dir
            .join("twilight.config.yaml")
            .to_string_lossy()
            .to_string(),
    }
}

fn new_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn sanitize_slug(input: &str) -> String {
    let cleaned = input
        .trim()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let parts: Vec<&str> = cleaned
        .split('/')
        .filter(|seg| !seg.is_empty() && *seg != "." && *seg != "..")
        .collect();
    if parts.is_empty() {
        return String::new();
    }
    let joined = parts.join("/");
    let lower = joined.to_lowercase();
    if lower.ends_with(".md") || lower.ends_with(".mdx") {
        joined
    } else {
        format!("{joined}.md")
    }
}

fn sanitize_json_id(input: &str) -> String {
    let cleaned = input
        .trim()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_string();
    let parts: Vec<&str> = cleaned
        .split('/')
        .filter(|seg| !seg.is_empty() && *seg != "." && *seg != "..")
        .collect();
    if parts.is_empty() {
        return String::new();
    }
    let joined = parts.join("/");
    if joined.to_lowercase().ends_with(".json") {
        joined
    } else {
        format!("{joined}.json")
    }
}

fn safe_join_inside(base: &Path, rel: &str) -> Result<PathBuf, String> {
    let mut candidate = base.to_path_buf();
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(p) => candidate.push(p),
            Component::CurDir => {}
            _ => return Err("非法路径：不允许越界访问目录".into()),
        }
    }
    Ok(candidate)
}

fn today_str() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

fn format_date_str(raw: Option<&str>) -> String {
    match raw {
        Some(s) if !s.trim().is_empty() => s.trim().chars().take(10).collect(),
        _ => today_str(),
    }
}

fn parse_frontmatter(raw: &str) -> (Mapping, String) {
    let normalized = raw.replace("\r\n", "\n");
    if let Some(rest) = normalized.strip_prefix("---\n") {
        if let Some(end_idx) = rest.find("\n---") {
            let fm_str = &rest[..end_idx];
            let after = &rest[end_idx + 4..];
            let body = after.strip_prefix('\n').unwrap_or(after).to_string();
            let map = serde_yaml::from_str::<Mapping>(fm_str).unwrap_or_default();
            return (map, body);
        }
    }
    (Mapping::new(), normalized)
}

fn yaml_get_str(map: &Mapping, key: &str) -> String {
    match map.get(Value::String(key.to_string())) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        _ => String::new(),
    }
}

fn yaml_get_bool(map: &Mapping, key: &str) -> bool {
    match map.get(Value::String(key.to_string())) {
        Some(Value::Bool(b)) => *b,
        _ => false,
    }
}

fn yaml_get_i64_opt(map: &Mapping, key: &str) -> Option<i64> {
    match map.get(Value::String(key.to_string())) {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn yaml_get_tags(map: &Mapping) -> Vec<String> {
    match map.get(Value::String("tags".to_string())) {
        Some(Value::Sequence(seq)) => seq
            .iter()
            .filter_map(|v| match v {
                Value::String(s) => Some(s.clone()),
                Value::Number(n) => Some(n.to_string()),
                _ => None,
            })
            .collect(),
        Some(Value::String(s)) => s
            .split(|c| c == ',' || c == '，')
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect(),
        _ => Vec::new(),
    }
}

fn walk_posts(dir: &Path, base_rel: &str, out: &mut Vec<PostSummary>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = if base_rel.is_empty() {
            name.clone()
        } else {
            format!("{base_rel}/{name}")
        };
        if path.is_dir() {
            walk_posts(&path, &rel, out);
        } else {
            let lower = name.to_lowercase();
            if lower.ends_with(".md") || lower.ends_with(".mdx") {
                if let Ok(raw) = fs::read_to_string(&path) {
                    let (fm, body) = parse_frontmatter(&raw);
                    let mtime = entry
                        .metadata()
                        .ok()
                        .and_then(|m| m.modified().ok())
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);
                    let fallback_title = name
                        .trim_end_matches(".mdx")
                        .trim_end_matches(".md")
                        .to_string();
                    let title = {
                        let t = yaml_get_str(&fm, "title");
                        if t.is_empty() { fallback_title } else { t }
                    };
                    let published_raw = yaml_get_str(&fm, "published");
                    let updated_raw = yaml_get_str(&fm, "updated");
                    let words = body.chars().filter(|c| !c.is_whitespace()).count();
                    out.push(PostSummary {
                        slug: rel.replace('\\', "/"),
                        title,
                        published: format_date_str(Some(&published_raw)),
                        updated: if updated_raw.is_empty() {
                            String::new()
                        } else {
                            format_date_str(Some(&updated_raw))
                        },
                        description: yaml_get_str(&fm, "description"),
                        category: yaml_get_str(&fm, "category"),
                        tags: yaml_get_tags(&fm),
                        cover: yaml_get_str(&fm, "cover"),
                        pinned: yaml_get_bool(&fm, "pinned"),
                        draft: yaml_get_bool(&fm, "draft"),
                        order: yaml_get_i64_opt(&fm, "order"),
                        words,
                        mtime,
                    });
                }
            }
        }
    }
}

fn walk_json_collection(dir: &Path, base_rel: &str, out: &mut Vec<ContentItem>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let rel = if base_rel.is_empty() {
            name.clone()
        } else {
            format!("{base_rel}/{name}")
        };
        if path.is_dir() {
            walk_json_collection(&path, &rel, out);
        } else if name.to_lowercase().ends_with(".json") {
            if let Ok(raw) = fs::read_to_string(&path) {
                if let Ok(data) = serde_json::from_str::<JsonValue>(&raw) {
                    out.push(ContentItem {
                        id: rel.replace('\\', "/"),
                        data,
                    });
                }
            }
        }
    }
}

fn validate_collection(name: &str) -> Result<(&'static str, bool), String> {
    // 返回 (目录名, 是否支持子目录)
    // skills / timeline / friends 在 Astro 中是 *.json 单层 glob，必须保存在根目录避免漏加载
    match name {
        "albums" => Ok(("albums", true)),
        "diary" => Ok(("diary", true)),
        "projects" => Ok(("projects", true)),
        "skills" => Ok(("skills", false)),
        "timeline" => Ok(("timeline", false)),
        "friends" => Ok(("friends", false)),
        _ => Err(format!("不支持的内容集合: {name}")),
    }
}

fn build_markdown_file(payload: &SavePostPayload) -> String {
    let mut fm = Mapping::new();
    let title = if payload.title.trim().is_empty() {
        "未命名文章".to_string()
    } else {
        payload.title.trim().to_string()
    };
    fm.insert(Value::String("title".into()), Value::String(title));
    fm.insert(
        Value::String("published".into()),
        Value::String(format_date_str(payload.published.as_deref())),
    );
    if let Some(updated) = payload.updated.as_deref() {
        if !updated.trim().is_empty() {
            fm.insert(
                Value::String("updated".into()),
                Value::String(format_date_str(Some(updated))),
            );
        }
    }
    fm.insert(
        Value::String("description".into()),
        Value::String(
            payload
                .description
                .clone()
                .unwrap_or_default()
                .trim()
                .to_string(),
        ),
    );
    let tags: Vec<Value> = payload
        .tags
        .clone()
        .unwrap_or_default()
        .split(|c| c == ',' || c == '，')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(Value::String)
        .collect();
    fm.insert(Value::String("tags".into()), Value::Sequence(tags));
    fm.insert(
        Value::String("category".into()),
        Value::String(
            payload
                .category
                .clone()
                .unwrap_or_default()
                .trim()
                .to_string(),
        ),
    );
    if let Some(cover) = payload.cover.as_deref() {
        if !cover.trim().is_empty() {
            fm.insert(
                Value::String("cover".into()),
                Value::String(cover.trim().to_string()),
            );
        }
    }
    fm.insert(
        Value::String("pinned".into()),
        Value::Bool(payload.pinned.unwrap_or(false)),
    );
    if let Some(ord) = payload.order {
        fm.insert(Value::String("order".into()), Value::Number(ord.into()));
    }
    fm.insert(
        Value::String("draft".into()),
        Value::Bool(payload.draft.unwrap_or(false)),
    );

    let yaml_block = serde_yaml::to_string(&fm).unwrap_or_default();
    let yaml_trimmed = yaml_block.trim();
    let body = payload
        .body
        .clone()
        .unwrap_or_default()
        .trim_start_matches(['\r', '\n'])
        .to_string();
    format!("---\n{yaml_trimmed}\n---\n\n{body}")
}

fn run_exec(cwd: &Path, program: &str, args: &[&str]) -> (bool, i32, String, String) {
    let mut cmd = new_command(program);
    cmd.args(args)
        .current_dir(cwd)
        .env("ASTRO_TELEMETRY_DISABLED", "1");
    match cmd.output() {
        Ok(out) => (
            out.status.success(),
            out.status.code().unwrap_or(1),
            String::from_utf8_lossy(&out.stdout).to_string(),
            String::from_utf8_lossy(&out.stderr).to_string(),
        ),
        Err(e) => (false, 1, String::new(), e.to_string()),
    }
}

fn run_shell(cwd: &Path, command_line: &str) -> CommandResult {
    let mut cmd = new_command("cmd");
    cmd.args(["/C", command_line])
        .current_dir(cwd)
        .env("GITHUB_ACTIONS", "true")
        .env("ASTRO_TELEMETRY_DISABLED", "1");
    match cmd.output() {
        Ok(out) => {
            let mut combined = String::from_utf8_lossy(&out.stdout).to_string();
            let err = String::from_utf8_lossy(&out.stderr);
            if !err.is_empty() {
                if !combined.is_empty() && !combined.ends_with('\n') {
                    combined.push('\n');
                }
                combined.push_str(&err);
            }
            CommandResult {
                ok: out.status.success(),
                code: out.status.code().unwrap_or(1),
                output: combined,
            }
        }
        Err(e) => CommandResult {
            ok: false,
            code: 1,
            output: e.to_string(),
        },
    }
}

fn kill_dev_server_inner(slot: &mut Option<Child>) {
    if let Some(mut child) = slot.take() {
        let pid = child.id();
        #[cfg(windows)]
        {
            let _ = new_command("taskkill")
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .output();
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn deep_merge_json(target: &mut JsonValue, patch: JsonValue) {
    match (target, patch) {
        (JsonValue::Object(t_map), JsonValue::Object(p_map)) => {
            for (k, v) in p_map {
                if let Some(existing) = t_map.get_mut(&k) {
                    deep_merge_json(existing, v);
                } else {
                    t_map.insert(k, v);
                }
            }
        }
        (t, p) => {
            *t = p;
        }
    }
}

fn render_markdown_with_anchors(markdown: &str, strip_frontmatter: bool) -> String {
    let normalized = markdown.replace("\r\n", "\n");
    let (content, line_offset): (&str, usize) = if strip_frontmatter {
        if let Some(rest) = normalized.strip_prefix("---\n") {
            if let Some(end_idx) = rest.find("\n---") {
                let after = &rest[end_idx + 4..];
                let body = after.strip_prefix('\n').unwrap_or(after);
                let consumed_bytes = normalized.len() - body.len();
                let skipped_lines = normalized[..consumed_bytes]
                    .bytes()
                    .filter(|&b| b == b'\n')
                    .count();
                (body, skipped_lines)
            } else {
                (normalized.as_str(), 0)
            }
        } else {
            (normalized.as_str(), 0)
        }
    } else {
        (normalized.as_str(), 0)
    };

    // Precompute byte offsets for each line start in `content`
    let mut line_starts: Vec<usize> = vec![0];
    for (idx, b) in content.bytes().enumerate() {
        if b == b'\n' {
            line_starts.push(idx + 1);
        }
    }
    let byte_to_line = |byte_pos: usize| -> usize {
        let idx = line_starts.partition_point(|&start| start <= byte_pos);
        line_offset + idx.saturating_sub(1)
    };

    let mut options = Options::empty();
    options.insert(Options::ENABLE_TABLES);
    options.insert(Options::ENABLE_FOOTNOTES);
    options.insert(Options::ENABLE_STRIKETHROUGH);
    options.insert(Options::ENABLE_TASKLISTS);

    let parser = Parser::new_ext(content, options).into_offset_iter();
    let mut events: Vec<Event> = Vec::new();
    let mut depth: usize = 0;

    for (event, range) in parser {
        match &event {
            Event::Start(tag) => {
                let is_block = matches!(
                    tag,
                    Tag::Paragraph
                        | Tag::Heading { .. }
                        | Tag::BlockQuote(_)
                        | Tag::CodeBlock(_)
                        | Tag::List(_)
                        | Tag::Table(_)
                        | Tag::HtmlBlock
                );
                let is_item = matches!(tag, Tag::Item);
                if depth == 0 && is_block {
                    let start_line = byte_to_line(range.start);
                    let end_line = byte_to_line(range.end.saturating_sub(1).max(range.start));
                    events.push(Event::Html(
                        format!(
                            "<div class=\"md-block-anchor\" data-line-start=\"{start_line}\" data-line-end=\"{end_line}\"></div>"
                        )
                        .into(),
                    ));
                }
                depth += 1;
                events.push(event);
                if is_item {
                    let start_line = byte_to_line(range.start);
                    let end_line = byte_to_line(range.end.saturating_sub(1).max(range.start));
                    events.push(Event::Html(
                        format!(
                            "<span class=\"md-block-anchor\" data-line-start=\"{start_line}\" data-line-end=\"{end_line}\"></span>"
                        )
                        .into(),
                    ));
                }
            }
            Event::End(_) => {
                depth = depth.saturating_sub(1);
                events.push(event);
            }
            Event::Rule if depth == 0 => {
                let start_line = byte_to_line(range.start);
                events.push(Event::Html(
                    format!(
                        "<div class=\"md-block-anchor\" data-line-start=\"{start_line}\" data-line-end=\"{start_line}\"></div>"
                    )
                    .into(),
                ));
                events.push(event);
            }
            _ => {
                events.push(event);
            }
        }
    }

    let mut html_out = String::new();
    html::push_html(&mut html_out, events.into_iter());
    html_out
}

// ---------------- Tauri Commands ----------------

#[tauri::command]
fn get_workspace(state: State<'_, AppState>) -> WorkspaceInfo {
    let dir = state.workspace.lock().unwrap().clone();
    build_workspace_info(&dir)
}

#[tauri::command]
fn set_workspace(path: String, state: State<'_, AppState>) -> Result<WorkspaceInfo, String> {
    let p = PathBuf::from(path.trim());
    if !p.is_dir() {
        return Err("目录不存在".into());
    }
    if !is_valid_blog_dir(&p) {
        return Err("该目录下未找到 twilight.config.yaml 或 src/content/posts".into());
    }
    save_workspace_config(&p);
    let mut guard = state.workspace.lock().unwrap();
    *guard = p.clone();
    Ok(build_workspace_info(&p))
}

#[tauri::command]
fn pick_workspace(state: State<'_, AppState>) -> Result<Option<WorkspaceInfo>, String> {
    let current = state.workspace.lock().unwrap().clone();
    let picked = rfd::FileDialog::new()
        .set_title("选择 Twilight 博客仓库根目录")
        .set_directory(&current)
        .pick_folder();
    let Some(folder) = picked else {
        return Ok(None);
    };
    if !is_valid_blog_dir(&folder) {
        return Err("所选目录下未找到 twilight.config.yaml 或 src/content/posts".into());
    }
    save_workspace_config(&folder);
    let mut guard = state.workspace.lock().unwrap();
    *guard = folder.clone();
    Ok(Some(build_workspace_info(&folder)))
}

#[tauri::command]
fn list_posts(state: State<'_, AppState>) -> Result<Vec<PostSummary>, String> {
    let root = state.workspace.lock().unwrap().clone();
    let posts_dir = root.join("src").join("content").join("posts");
    let mut results = Vec::new();
    walk_posts(&posts_dir, "", &mut results);
    results.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| a.order.unwrap_or(i64::MAX).cmp(&b.order.unwrap_or(i64::MAX)))
            .then_with(|| b.published.cmp(&a.published))
            .then_with(|| b.mtime.cmp(&a.mtime))
    });
    Ok(results)
}

#[tauri::command]
fn get_post(slug: String, state: State<'_, AppState>) -> Result<PostDetail, String> {
    let clean = sanitize_slug(&slug);
    if clean.is_empty() {
        return Err("缺少 slug 参数".into());
    }
    let root = state.workspace.lock().unwrap().clone();
    let posts_dir = root.join("src").join("content").join("posts");
    let full = safe_join_inside(&posts_dir, &clean)?;
    if !full.is_file() {
        return Err("文章不存在".into());
    }
    let raw = fs::read_to_string(&full).map_err(|e| e.to_string())?;
    let (fm, body) = parse_frontmatter(&raw);
    let published_raw = yaml_get_str(&fm, "published");
    let updated_raw = yaml_get_str(&fm, "updated");
    Ok(PostDetail {
        slug: clean,
        title: yaml_get_str(&fm, "title"),
        published: format_date_str(Some(&published_raw)),
        updated: if updated_raw.is_empty() {
            String::new()
        } else {
            format_date_str(Some(&updated_raw))
        },
        description: yaml_get_str(&fm, "description"),
        category: yaml_get_str(&fm, "category"),
        tags: yaml_get_tags(&fm),
        cover: yaml_get_str(&fm, "cover"),
        pinned: yaml_get_bool(&fm, "pinned"),
        draft: yaml_get_bool(&fm, "draft"),
        order: yaml_get_i64_opt(&fm, "order"),
        body,
    })
}

#[tauri::command]
fn reorder_posts(
    slugs: Vec<String>,
    reset: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let root = state.workspace.lock().unwrap().clone();
    let posts_dir = root.join("src").join("content").join("posts");
    let do_reset = reset.unwrap_or(false);

    for (idx, raw_slug) in slugs.iter().enumerate() {
        let clean = sanitize_slug(raw_slug);
        if clean.is_empty() {
            continue;
        }
        let full = safe_join_inside(&posts_dir, &clean)?;
        if !full.is_file() {
            continue;
        }
        let raw = fs::read_to_string(&full).map_err(|e| e.to_string())?;
        let (mut fm, body) = parse_frontmatter(&raw);
        let key = Value::String("order".into());
        if do_reset {
            fm.remove(&key);
        } else {
            fm.insert(key, Value::Number(((idx as i64) + 1).into()));
        }
        let yaml_block = serde_yaml::to_string(&fm).unwrap_or_default();
        let yaml_trimmed = yaml_block.trim();
        let body_clean = body.trim_start_matches(['\r', '\n']);
        let next_content = format!("---\n{yaml_trimmed}\n---\n\n{body_clean}");
        fs::write(&full, next_content).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn save_post(payload: SavePostPayload, state: State<'_, AppState>) -> Result<String, String> {
    let raw_slug = payload
        .slug
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&payload.title);
    let slug = sanitize_slug(raw_slug);
    if slug.is_empty() {
        return Err("请填写有效的文件名或标题".into());
    }

    let root = state.workspace.lock().unwrap().clone();
    let posts_dir = root.join("src").join("content").join("posts");
    let target = safe_join_inside(&posts_dir, &slug)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    if let Some(orig) = payload.original_slug.as_deref() {
        let old_slug = sanitize_slug(orig);
        if !old_slug.is_empty() && old_slug != slug {
            if let Ok(old_path) = safe_join_inside(&posts_dir, &old_slug) {
                if old_path.is_file() {
                    let _ = fs::remove_file(old_path);
                }
            }
        }
    }

    let content = build_markdown_file(&payload);
    fs::write(&target, content).map_err(|e| e.to_string())?;
    Ok(slug)
}

#[tauri::command]
fn delete_post(slug: String, state: State<'_, AppState>) -> Result<(), String> {
    let clean = sanitize_slug(&slug);
    if clean.is_empty() {
        return Err("缺少 slug 参数".into());
    }
    let root = state.workspace.lock().unwrap().clone();
    let posts_dir = root.join("src").join("content").join("posts");
    let full = safe_join_inside(&posts_dir, &clean)?;
    if full.is_file() {
        fs::remove_file(&full).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn sanitize_asset_segment(input: &str) -> String {
    let mut out = String::new();
    for ch in input.trim().chars() {
        if matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || ch.is_control() {
            out.push('-');
        } else if ch.is_whitespace() {
            out.push('-');
        } else {
            out.push(ch);
        }
    }
    let trimmed = out.trim_matches(['-', '.']);
    if trimmed.is_empty() {
        format!("post-{}", Local::now().format("%Y%m%d%H%M%S"))
    } else {
        trimmed.to_string()
    }
}

fn is_external_or_site_asset(raw: &str) -> bool {
    let lower = raw.trim().to_lowercase();
    lower.is_empty()
        || lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("data:")
        || lower.starts_with("blob:")
        || lower.starts_with("twilight:")
        || lower.starts_with("//")
        || lower.starts_with("/assets/")
}

fn resolve_local_image_source(md_dir: &Path, base_name: &str, raw_ref: &str) -> Option<PathBuf> {
    let mut cleaned = raw_ref.trim().trim_matches(['<', '>']).trim().to_string();
    if let Some(rest) = cleaned.strip_prefix("file:///") {
        cleaned = rest.to_string();
    } else if let Some(rest) = cleaned.strip_prefix("file://") {
        cleaned = rest.to_string();
    }
    if let Some((before_q, _)) = cleaned.split_once('?') {
        cleaned = before_q.to_string();
    }
    if let Some((before_h, _)) = cleaned.split_once('#') {
        cleaned = before_h.to_string();
    }
    let decoded = percent_decode_path(&cleaned);
    let normalized = decoded.replace('/', std::path::MAIN_SEPARATOR_STR);
    let direct = PathBuf::from(&normalized);
    if direct.is_absolute() && direct.is_file() {
        return Some(direct);
    }

    let rel_clean = normalized
        .trim_start_matches(".\\")
        .trim_start_matches("./");
    let candidates = [
        md_dir.join(rel_clean),
        md_dir.join(format!("{base_name}.assets")).join(rel_clean),
        md_dir.join("assets").join(rel_clean),
        md_dir.join("images").join(rel_clean),
    ];
    for cand in candidates {
        if cand.is_file() {
            return Some(cand);
        }
    }
    None
}

struct ImageImportCtx<'a> {
    md_dir: &'a Path,
    base_name: &'a str,
    dest_dir: PathBuf,
    url_prefix: String,
    copied_map: std::collections::HashMap<PathBuf, String>,
    used_names: std::collections::HashSet<String>,
    copied_count: usize,
    missing: Vec<String>,
}

impl<'a> ImageImportCtx<'a> {
    fn import_ref(&mut self, raw_ref: &str) -> Option<String> {
        let trimmed = raw_ref.trim();
        if is_external_or_site_asset(trimmed) {
            return None;
        }
        let Some(src_path) = resolve_local_image_source(self.md_dir, self.base_name, trimmed) else {
            if !self.missing.iter().any(|m| m == trimmed) {
                self.missing.push(trimmed.to_string());
            }
            return None;
        };
        let canonical = fs::canonicalize(&src_path).unwrap_or_else(|_| src_path.clone());
        if let Some(existing_url) = self.copied_map.get(&canonical) {
            return Some(existing_url.clone());
        }

        if fs::create_dir_all(&self.dest_dir).is_err() {
            return None;
        }

        let orig_stem = src_path
            .file_stem()
            .and_then(|s| s.to_str())
            .map(sanitize_asset_segment)
            .unwrap_or_else(|| "image".to_string());
        let orig_ext = src_path
            .extension()
            .and_then(|s| s.to_str())
            .map(|e| e.to_lowercase())
            .filter(|e| !e.is_empty())
            .unwrap_or_else(|| "png".to_string());

        let mut candidate_name = format!("{orig_stem}.{orig_ext}");
        let mut suffix = 2usize;
        while self.used_names.contains(&candidate_name.to_lowercase()) {
            candidate_name = format!("{orig_stem}-{suffix}.{orig_ext}");
            suffix += 1;
        }
        let dest_path = self.dest_dir.join(&candidate_name);
        if fs::copy(&src_path, &dest_path).is_err() {
            return None;
        }
        self.used_names.insert(candidate_name.to_lowercase());
        let public_url = format!("{}/{}", self.url_prefix, candidate_name);
        self.copied_map.insert(canonical, public_url.clone());
        self.copied_count += 1;
        Some(public_url)
    }
}

fn split_md_dest_and_title(inner: &str) -> (&str, &str) {
    let trimmed = inner.trim();
    if let Some(rest) = trimmed.strip_prefix('<') {
        if let Some(end_angle) = rest.find('>') {
            let dest = &rest[..end_angle];
            let tail = &rest[end_angle + 1..];
            return (dest, tail);
        }
    }
    // 查找空格后跟着标题引号或纯空格分隔
    let bytes = trimmed.as_bytes();
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b' ' || b == b'\t' {
            let tail = trimmed[idx..].trim_start();
            if tail.starts_with('"') || tail.starts_with('\'') || tail.starts_with('(') {
                return (&trimmed[..idx], &trimmed[idx..]);
            }
        }
    }
    (trimmed, "")
}

fn rewrite_markdown_local_images(body: &str, ctx: &mut ImageImportCtx<'_>) -> String {
    // Pass 1: Markdown ![alt](...) 与 Obsidian ![[...]]
    let mut pass1 = String::with_capacity(body.len());
    let mut i = 0;
    let bytes = body.as_bytes();
    while i < bytes.len() {
        // Obsidian wikilink image: ![[file.png|alias]]
        if body[i..].starts_with("![[") {
            if let Some(rel_end) = body[i + 3..].find("]]") {
                let inner = &body[i + 3..i + 3 + rel_end];
                let (target, alias) = match inner.split_once('|') {
                    Some((t, a)) => (t.trim(), a.trim()),
                    None => (inner.trim(), ""),
                };
                if let Some(new_url) = ctx.import_ref(target) {
                    let alt = if alias.is_empty() {
                        Path::new(target)
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or("image")
                    } else {
                        alias
                    };
                    pass1.push_str(&format!("![{alt}]({new_url})"));
                    i += 3 + rel_end + 2;
                    continue;
                }
            }
        }

        // Standard Markdown image: ![alt](target "title")
        if body[i..].starts_with("![") {
            // Find matching ']'
            let mut j = i + 2;
            let mut found_bracket = None;
            while j < bytes.len() {
                if bytes[j] == b'\\' && j + 1 < bytes.len() {
                    j += 2;
                    continue;
                }
                if bytes[j] == b']' {
                    found_bracket = Some(j);
                    break;
                }
                if bytes[j] == b'\n' {
                    break;
                }
                j += 1;
            }
            if let Some(close_b) = found_bracket {
                if close_b + 1 < bytes.len() && bytes[close_b + 1] == b'(' {
                    let mut k = close_b + 2;
                    let mut depth = 1i32;
                    let mut in_angle = false;
                    let mut found_paren = None;
                    while k < bytes.len() {
                        match bytes[k] {
                            b'\\' if k + 1 < bytes.len() => {
                                k += 2;
                                continue;
                            }
                            b'<' if k == close_b + 2 => in_angle = true,
                            b'>' if in_angle => in_angle = false,
                            b'(' if !in_angle => depth += 1,
                            b')' if !in_angle => {
                                depth -= 1;
                                if depth == 0 {
                                    found_paren = Some(k);
                                    break;
                                }
                            }
                            b'\n' => break,
                            _ => {}
                        }
                        k += 1;
                    }
                    if let Some(close_p) = found_paren {
                        let alt = &body[i + 2..close_b];
                        let inner = &body[close_b + 2..close_p];
                        let (dest, tail) = split_md_dest_and_title(inner);
                        if let Some(new_url) = ctx.import_ref(dest) {
                            pass1.push_str(&format!("![{alt}]({new_url}{tail})"));
                            i = close_p + 1;
                            continue;
                        }
                    }
                }
            }
        }

        let ch = body[i..].chars().next().unwrap();
        pass1.push(ch);
        i += ch.len_utf8();
    }

    // Pass 2: HTML <img ... src="..." ...>（纯 ASCII 大小写无关扫描，避免 Unicode to_lowercase 字节偏移错位）
    let mut out = String::with_capacity(pass1.len());
    let mut pos = 0;
    let p_bytes = pass1.as_bytes();
    while pos < p_bytes.len() {
        if pos + 4 <= p_bytes.len() && p_bytes[pos..pos + 4].eq_ignore_ascii_case(b"<img") {
            let after_tag = pos + 4;
            let next_ok = p_bytes
                .get(after_tag)
                .map(|b| b.is_ascii_whitespace() || *b == b'/' || *b == b'>')
                .unwrap_or(false);
            if next_ok {
                if let Some(gt_rel) = pass1[after_tag..].find('>') {
                    let tag_end = after_tag + gt_rel + 1;
                    let tag_slice = &pass1[pos..tag_end];
                    let tag_bytes = tag_slice.as_bytes();
                    let src_pos = tag_bytes
                        .windows(4)
                        .position(|w| w.eq_ignore_ascii_case(b"src="));
                    if let Some(sp) = src_pos {
                        let val_start = sp + 4;
                        let rest = &tag_slice[val_start..];
                        let quote = rest.as_bytes().first().copied();
                        if quote == Some(b'"') || quote == Some(b'\'') {
                            let q_char = quote.unwrap() as char;
                            if let Some(end_q) = rest[1..].find(q_char) {
                                let raw_src = &rest[1..1 + end_q];
                                if let Some(new_url) = ctx.import_ref(raw_src) {
                                    out.push_str(&tag_slice[..val_start + 1]);
                                    out.push_str(&new_url);
                                    out.push_str(&rest[1 + end_q..]);
                                    pos = tag_end;
                                    continue;
                                }
                            }
                        }
                    }
                    out.push_str(tag_slice);
                    pos = tag_end;
                    continue;
                }
            }
        }
        let ch = pass1[pos..].chars().next().unwrap();
        out.push(ch);
        pos += ch.len_utf8();
    }
    out
}

#[tauri::command]
fn import_local_markdown(state: State<'_, AppState>) -> Result<Option<ImportedMarkdown>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("选择要导入的本地 Markdown 文件")
        .add_filter("Markdown 文件", &["md", "mdx", "markdown", "txt"])
        .pick_file();

    let Some(md_path) = picked else {
        return Ok(None);
    };

    let raw_bytes = fs::read_to_string(&md_path).map_err(|e| format!("读取文件失败: {e}"))?;
    let raw = raw_bytes.trim_start_matches('\u{feff}');
    let file_name = md_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("imported.md")
        .to_string();
    let base_name = md_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("imported")
        .to_string();
    let md_dir = md_path.parent().unwrap_or_else(|| Path::new("."));

    let (fm, raw_body) = parse_frontmatter(raw);
    let title_fm = yaml_get_str(&fm, "title");
    let title = if title_fm.trim().is_empty() {
        base_name.clone()
    } else {
        title_fm
    };
    let published_raw = yaml_get_str(&fm, "published");
    let published = if published_raw.trim().is_empty() {
        today_str()
    } else {
        format_date_str(Some(&published_raw))
    };
    let description = yaml_get_str(&fm, "description");
    let category_fm = yaml_get_str(&fm, "category");
    let category = if category_fm.trim().is_empty() {
        "随笔".to_string()
    } else {
        category_fm
    };
    let tags = yaml_get_tags(&fm);
    let mut cover = yaml_get_str(&fm, "cover");
    let pinned = yaml_get_bool(&fm, "pinned");
    let draft = yaml_get_bool(&fm, "draft");

    let root = state.workspace.lock().unwrap().clone();
    let asset_folder = sanitize_asset_segment(&base_name);
    let dest_dir = root
        .join("public")
        .join("assets")
        .join("images")
        .join("posts")
        .join(&asset_folder);
    let url_prefix = format!("/assets/images/posts/{asset_folder}");

    let mut ctx = ImageImportCtx {
        md_dir,
        base_name: &base_name,
        dest_dir,
        url_prefix,
        copied_map: std::collections::HashMap::new(),
        used_names: std::collections::HashSet::new(),
        copied_count: 0,
        missing: Vec::new(),
    };

    if !cover.trim().is_empty() {
        if let Some(new_cover) = ctx.import_ref(&cover) {
            cover = new_cover;
        }
    }

    let rewritten_body = rewrite_markdown_local_images(&raw_body, &mut ctx);
    let slug = sanitize_slug(&format!("{base_name}.md"));

    Ok(Some(ImportedMarkdown {
        file_name,
        slug,
        title,
        published,
        description,
        category,
        tags,
        cover,
        pinned,
        draft,
        body: rewritten_body,
        copied_images: ctx.copied_count,
        missing_images: ctx.missing,
    }))
}

#[tauri::command]
fn render_markdown(markdown: String, strip_frontmatter: Option<bool>) -> String {
    render_markdown_with_anchors(&markdown, strip_frontmatter.unwrap_or(false))
}

#[tauri::command]
fn upload_image(
    filename: String,
    data_url: String,
    subdir: Option<String>,
    state: State<'_, AppState>,
) -> Result<UploadResult, String> {
    let prefix = "data:image/";
    if !data_url.starts_with(prefix) {
        return Err("无效的图片数据".into());
    }
    let Some((meta, b64)) = data_url.split_once(";base64,") else {
        return Err("无效的 Base64 图片格式".into());
    };
    let mime_sub = meta.trim_start_matches(prefix);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("图片解码失败: {e}"))?;

    let orig_path = Path::new(&filename);
    let ext = orig_path
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| !e.is_empty())
        .map(|e| format!(".{}", e.to_lowercase()))
        .unwrap_or_else(|| {
            let sub = mime_sub.replace("jpeg", "jpg");
            let clean_ext = sub.split('+').next().unwrap_or("png");
            format!(".{clean_ext}")
        });

    let stem = orig_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("img");
    let safe_base: String = stem
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '_' || c == '-' || ('\u{4e00}'..='\u{9fa5}').contains(&c)
            {
                c
            } else {
                '-'
            }
        })
        .take(40)
        .collect();
    let safe_base = if safe_base.trim_matches('-').is_empty() {
        "img".to_string()
    } else {
        safe_base
    };

    let ts = Local::now().timestamp_millis();
    let final_name = format!("{ts}-{safe_base}{ext}");

    let sub = subdir
        .as_deref()
        .map(|s| s.trim().trim_matches('/'))
        .filter(|s| !s.is_empty() && !s.contains(".."))
        .unwrap_or("uploads");

    let root = state.workspace.lock().unwrap().clone();
    let images_root = root.join("public").join("assets").join("images");
    let upload_dir = safe_join_inside(&images_root, sub)?;
    fs::create_dir_all(&upload_dir).map_err(|e| e.to_string())?;
    let dest = safe_join_inside(&upload_dir, &final_name)?;
    fs::write(&dest, bytes).map_err(|e| e.to_string())?;

    let url = format!("/assets/images/{sub}/{final_name}");
    Ok(UploadResult {
        markdown: format!("![{safe_base}]({url})"),
        url,
    })
}

fn value_path_str(val: &Value, keys: &[&str]) -> String {
    let mut cur = val;
    for k in keys {
        match cur.get(*k) {
            Some(next) => cur = next,
            None => return String::new(),
        }
    }
    match cur {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        _ => String::new(),
    }
}

fn value_path_i64(val: &Value, keys: &[&str], default: i64) -> i64 {
    let mut cur = val;
    for k in keys {
        match cur.get(*k) {
            Some(next) => cur = next,
            None => return default,
        }
    }
    cur.as_i64().unwrap_or(default)
}

fn value_path_bool(val: &Value, keys: &[&str]) -> bool {
    let mut cur = val;
    for k in keys {
        match cur.get(*k) {
            Some(next) => cur = next,
            None => return false,
        }
    }
    cur.as_bool().unwrap_or(false)
}

fn ensure_mapping<'a>(val: &'a mut Value, key: &str) -> &'a mut Value {
    if !val.is_mapping() {
        *val = Value::Mapping(Mapping::new());
    }
    let map = val.as_mapping_mut().unwrap();
    let k = Value::String(key.to_string());
    if !map.contains_key(&k) {
        map.insert(k.clone(), Value::Mapping(Mapping::new()));
    }
    map.get_mut(&k).unwrap()
}

fn set_mapping_val(val: &mut Value, key: &str, new_val: Value) {
    if !val.is_mapping() {
        *val = Value::Mapping(Mapping::new());
    }
    val.as_mapping_mut()
        .unwrap()
        .insert(Value::String(key.to_string()), new_val);
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> Result<SiteSettings, String> {
    let root = state.workspace.lock().unwrap().clone();
    let cfg_path = root.join("twilight.config.yaml");
    let raw_yaml = fs::read_to_string(&cfg_path).map_err(|e| format!("读取配置失败: {e}"))?;
    let cfg: Value = serde_yaml::from_str(&raw_yaml).unwrap_or(Value::Mapping(Mapping::new()));
    let about_path = root.join("src").join("content").join("about.md");
    let about_md = fs::read_to_string(&about_path).unwrap_or_default();

    let default_theme = value_path_str(&cfg, &["site", "defaultTheme"]);
    let wallpaper_mode = value_path_str(&cfg, &["site", "wallpaper", "mode"]);
    let giscus_category = value_path_str(&cfg, &["post", "comment", "giscus", "category"]);

    Ok(SiteSettings {
        site_title: value_path_str(&cfg, &["site", "title"]),
        site_subtitle: value_path_str(&cfg, &["site", "subtitle"]),
        site_url: value_path_str(&cfg, &["site", "siteURL"]),
        hue: value_path_i64(&cfg, &["site", "themeColor", "hue"], 250),
        default_theme: if default_theme.is_empty() {
            "dark".into()
        } else {
            default_theme
        },
        wallpaper_mode: if wallpaper_mode.is_empty() {
            "banner".into()
        } else {
            wallpaper_mode
        },
        profile_name: value_path_str(&cfg, &["profile", "name"]),
        profile_bio: value_path_str(&cfg, &["profile", "bio"]),
        announcement_title: value_path_str(&cfg, &["announcement", "title"]),
        announcement_content: value_path_str(&cfg, &["announcement", "content"]),
        site_start_date: value_path_str(&cfg, &["footer", "siteStartDate"]),
        giscus_enable: value_path_bool(&cfg, &["post", "comment", "enable"]),
        giscus_repo: value_path_str(&cfg, &["post", "comment", "giscus", "repo"]),
        giscus_repo_id: value_path_str(&cfg, &["post", "comment", "giscus", "repoId"]),
        giscus_category: if giscus_category.is_empty() {
            "Announcements".into()
        } else {
            giscus_category
        },
        giscus_category_id: value_path_str(&cfg, &["post", "comment", "giscus", "categoryId"]),
        about_markdown: about_md,
    })
}

#[tauri::command]
fn save_settings(settings: SiteSettings, state: State<'_, AppState>) -> Result<(), String> {
    let root = state.workspace.lock().unwrap().clone();
    let cfg_path = root.join("twilight.config.yaml");
    let raw_yaml = fs::read_to_string(&cfg_path).unwrap_or_default();
    let mut cfg: Value = serde_yaml::from_str(&raw_yaml).unwrap_or(Value::Mapping(Mapping::new()));

    {
        let site = ensure_mapping(&mut cfg, "site");
        set_mapping_val(site, "title", Value::String(settings.site_title));
        set_mapping_val(site, "subtitle", Value::String(settings.site_subtitle));
        set_mapping_val(site, "siteURL", Value::String(settings.site_url));
        set_mapping_val(site, "defaultTheme", Value::String(settings.default_theme));
        let theme_color = ensure_mapping(site, "themeColor");
        set_mapping_val(theme_color, "hue", Value::Number(settings.hue.into()));
        let wallpaper = ensure_mapping(site, "wallpaper");
        set_mapping_val(wallpaper, "mode", Value::String(settings.wallpaper_mode));
    }
    {
        let profile = ensure_mapping(&mut cfg, "profile");
        set_mapping_val(profile, "name", Value::String(settings.profile_name));
        set_mapping_val(profile, "bio", Value::String(settings.profile_bio));
    }
    {
        let ann = ensure_mapping(&mut cfg, "announcement");
        set_mapping_val(ann, "title", Value::String(settings.announcement_title));
        set_mapping_val(ann, "content", Value::String(settings.announcement_content));
    }
    {
        let footer = ensure_mapping(&mut cfg, "footer");
        set_mapping_val(footer, "siteStartDate", Value::String(settings.site_start_date));
    }
    {
        let post = ensure_mapping(&mut cfg, "post");
        let comment = ensure_mapping(post, "comment");
        set_mapping_val(comment, "enable", Value::Bool(settings.giscus_enable));
        set_mapping_val(comment, "provider", Value::String("giscus".into()));
        let giscus = ensure_mapping(comment, "giscus");
        set_mapping_val(giscus, "repo", Value::String(settings.giscus_repo));
        set_mapping_val(giscus, "repoId", Value::String(settings.giscus_repo_id));
        set_mapping_val(giscus, "category", Value::String(settings.giscus_category));
        set_mapping_val(
            giscus,
            "categoryId",
            Value::String(settings.giscus_category_id),
        );
    }

    let dumped = serde_yaml::to_string(&cfg).map_err(|e| format!("序列化 YAML 失败: {e}"))?;
    fs::write(&cfg_path, dumped).map_err(|e| format!("写入配置失败: {e}"))?;

    Ok(())
}

#[tauri::command]
fn save_about(markdown: String, state: State<'_, AppState>) -> Result<(), String> {
    let root = state.workspace.lock().unwrap().clone();
    let about_path = root.join("src").join("content").join("about.md");
    fs::write(&about_path, markdown).map_err(|e| format!("写入关于页失败: {e}"))?;
    Ok(())
}

// 完整页面配置读写（供「页面装修」模块可视化编辑与预览）
#[tauri::command]
fn get_page_config(state: State<'_, AppState>) -> Result<JsonValue, String> {
    let root = state.workspace.lock().unwrap().clone();
    let cfg_path = root.join("twilight.config.yaml");
    let raw_yaml = fs::read_to_string(&cfg_path).map_err(|e| format!("读取配置失败: {e}"))?;
    let val: JsonValue =
        serde_yaml::from_str(&raw_yaml).map_err(|e| format!("解析 YAML 失败: {e}"))?;
    Ok(val)
}

#[tauri::command]
fn save_page_config(patch: JsonValue, state: State<'_, AppState>) -> Result<(), String> {
    let root = state.workspace.lock().unwrap().clone();
    let cfg_path = root.join("twilight.config.yaml");
    let raw_yaml = fs::read_to_string(&cfg_path).unwrap_or_default();
    let mut current: JsonValue =
        serde_yaml::from_str(&raw_yaml).unwrap_or_else(|_| JsonValue::Object(Default::default()));
    deep_merge_json(&mut current, patch);
    let dumped = serde_yaml::to_string(&current).map_err(|e| format!("序列化 YAML 失败: {e}"))?;
    fs::write(&cfg_path, dumped).map_err(|e| format!("写入 twilight.config.yaml 失败: {e}"))?;
    Ok(())
}

// 子页面 JSON 数据集合（albums / diary / projects / skills / timeline / friends）
#[tauri::command]
fn list_content_collection(
    collection: String,
    state: State<'_, AppState>,
) -> Result<Vec<ContentItem>, String> {
    let (col, _) = validate_collection(&collection)?;
    let root = state.workspace.lock().unwrap().clone();
    let dir = root.join("src").join("content").join(col);
    let mut items = Vec::new();
    walk_json_collection(&dir, "", &mut items);
    items.sort_by(|a, b| {
        let ord_a = a
            .data
            .get("order")
            .and_then(|v| v.as_i64())
            .unwrap_or(i64::MAX);
        let ord_b = b
            .data
            .get("order")
            .and_then(|v| v.as_i64())
            .unwrap_or(i64::MAX);
        ord_a.cmp(&ord_b).then_with(|| a.id.cmp(&b.id))
    });
    Ok(items)
}

#[tauri::command]
fn reorder_content_collection(
    collection: String,
    ids: Vec<String>,
    reset: Option<bool>,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (col, _) = validate_collection(&collection)?;
    let root = state.workspace.lock().unwrap().clone();
    let dir = root.join("src").join("content").join(col);
    let do_reset = reset.unwrap_or(false);

    for (idx, raw_id) in ids.iter().enumerate() {
        let clean = sanitize_json_id(raw_id);
        if clean.is_empty() {
            continue;
        }
        let full = safe_join_inside(&dir, &clean)?;
        if !full.is_file() {
            continue;
        }
        let raw = fs::read_to_string(&full).map_err(|e| e.to_string())?;
        let mut data: JsonValue =
            serde_json::from_str(&raw).map_err(|e| format!("解析 JSON 失败: {e}"))?;
        if let Some(obj) = data.as_object_mut() {
            if do_reset {
                obj.remove("order");
            } else {
                obj.insert("order".into(), JsonValue::Number(((idx as i64) + 1).into()));
            }
        }
        let formatted =
            serde_json::to_string_pretty(&data).map_err(|e| format!("序列化 JSON 失败: {e}"))?;
        fs::write(&full, formatted).map_err(|e| format!("写入排序失败: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn save_content_item(
    collection: String,
    id: String,
    original_id: Option<String>,
    data: JsonValue,
    state: State<'_, AppState>,
) -> Result<String, String> {
    let (col, allow_nested) = validate_collection(&collection)?;
    let mut clean_id = sanitize_json_id(&id);
    if !allow_nested {
        // 单层 glob 集合（skills/timeline/friends）强制扁平文件名，确保 Astro 必然加载
        clean_id = clean_id.replace('/', "-");
    }
    if clean_id.is_empty() {
        return Err("请填写有效的文件标识名".into());
    }
    let root = state.workspace.lock().unwrap().clone();
    let dir = root.join("src").join("content").join(col);
    let target = safe_join_inside(&dir, &clean_id)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    if let Some(orig) = original_id.as_deref() {
        let old_id = sanitize_json_id(orig);
        if !old_id.is_empty() && old_id != clean_id {
            if let Ok(old_path) = safe_join_inside(&dir, &old_id) {
                if old_path.is_file() {
                    let _ = fs::remove_file(old_path);
                }
            }
        }
    }

    let formatted =
        serde_json::to_string_pretty(&data).map_err(|e| format!("JSON 序列化失败: {e}"))?;
    fs::write(&target, formatted).map_err(|e| format!("保存失败: {e}"))?;
    Ok(clean_id)
}

#[tauri::command]
fn delete_content_item(
    collection: String,
    id: String,
    state: State<'_, AppState>,
) -> Result<(), String> {
    let (col, _) = validate_collection(&collection)?;
    let clean_id = sanitize_json_id(&id);
    if clean_id.is_empty() {
        return Err("缺少条目 ID".into());
    }
    let root = state.workspace.lock().unwrap().clone();
    let dir = root.join("src").join("content").join(col);
    let target = safe_join_inside(&dir, &clean_id)?;
    if target.is_file() {
        fs::remove_file(&target).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn git_status(state: State<'_, AppState>) -> Result<GitStatus, String> {
    let root = state.workspace.lock().unwrap().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (_, _, branch_out, _) = run_exec(&root, "git", &["branch", "--show-current"]);
        let (_, _, status_out, _) = run_exec(&root, "git", &["status", "--short"]);
        let (_, _, remote_out, _) = run_exec(&root, "git", &["remote", "get-url", "origin"]);
        let (_, _, log_out, _) = run_exec(&root, "git", &["log", "-n", "8", "--oneline"]);

        let branch = branch_out.trim().to_string();
        let changes: Vec<String> = status_out
            .lines()
            .map(|l| l.trim_end().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        let recent_commits: Vec<String> = log_out
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();

        Ok(GitStatus {
            branch: if branch.is_empty() {
                "main".into()
            } else {
                branch
            },
            remote: remote_out.trim().to_string(),
            changes,
            recent_commits,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn run_build(state: State<'_, AppState>) -> Result<CommandResult, String> {
    let root = state.workspace.lock().unwrap().clone();
    tauri::async_runtime::spawn_blocking(move || run_shell(&root, "pnpm build"))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn publish_blog(
    message: String,
    skip_build: bool,
    state: State<'_, AppState>,
) -> Result<PublishResult, String> {
    let root = state.workspace.lock().unwrap().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut logs: Vec<String> = Vec::new();

        if !skip_build {
            logs.push("▶ 正在执行静态构建验证 (pnpm build)...".into());
            let build_res = run_shell(&root, "pnpm build");
            let tail: String = build_res
                .output
                .chars()
                .rev()
                .take(1800)
                .collect::<String>()
                .chars()
                .rev()
                .collect();
            logs.push(tail);
            if !build_res.ok {
                return PublishResult {
                    ok: false,
                    step: "build".into(),
                    message: "本地构建失败，已中止推送".into(),
                    logs: logs.join("\n"),
                };
            }
            logs.push("✅ 本地构建通过".into());
        }

        let (add_ok, _, _, add_err) = run_exec(&root, "git", &["add", "-A"]);
        if !add_ok {
            return PublishResult {
                ok: false,
                step: "git-add".into(),
                message: if add_err.trim().is_empty() {
                    "git add 失败".into()
                } else {
                    add_err
                },
                logs: logs.join("\n"),
            };
        }

        let commit_msg = if message.trim().is_empty() {
            format!("docs: update blog ({})", today_str())
        } else {
            message.trim().to_string()
        };

        let (_, _, porcelain, _) = run_exec(&root, "git", &["status", "--porcelain"]);
        if !porcelain.trim().is_empty() {
            let (c_ok, _, c_out, c_err) = run_exec(&root, "git", &["commit", "-m", &commit_msg]);
            let summary = if !c_out.trim().is_empty() {
                c_out.trim().to_string()
            } else {
                c_err.trim().to_string()
            };
            logs.push(format!("▶ git commit:\n{summary}"));
            if !c_ok {
                return PublishResult {
                    ok: false,
                    step: "git-commit".into(),
                    message: if c_err.trim().is_empty() {
                        "git commit 失败".into()
                    } else {
                        c_err
                    },
                    logs: logs.join("\n"),
                };
            }
            let (_, _, stat_out, _) = run_exec(&root, "git", &["show", "--stat", "--oneline", "-1"]);
            if !stat_out.trim().is_empty() {
                logs.push(format!("📦 本次已提交文件清单：\n{}", stat_out.trim()));
            }
        } else {
            logs.push("ℹ 工作区无新增变更，将直接推送现有提交".into());
        }

        let (_, _, branch_out, _) = run_exec(&root, "git", &["branch", "--show-current"]);
        let branch = if branch_out.trim().is_empty() {
            "main".to_string()
        } else {
            branch_out.trim().to_string()
        };

        let (p_ok, _, p_out, p_err) = run_exec(&root, "git", &["push", "-u", "origin", &branch]);
        logs.push(
            format!("▶ git push ({branch}):\n{p_out}\n{p_err}")
                .trim()
                .to_string(),
        );
        if !p_ok {
            return PublishResult {
                ok: false,
                step: "git-push".into(),
                message: if p_err.trim().is_empty() {
                    "git push 失败".into()
                } else {
                    p_err
                },
                logs: logs.join("\n"),
            };
        }

        PublishResult {
            ok: true,
            step: "done".into(),
            message: "已成功推送到 GitHub，GitHub Actions 正在自动构建部署！".into(),
            logs: logs.join("\n"),
        }
    })
    .await
    .map_err(|e| e.to_string())
}

fn is_dev_server_ready() -> bool {
    if let Ok(addr) = "127.0.0.1:4321".parse::<std::net::SocketAddr>() {
        return std::net::TcpStream::connect_timeout(
            &addr,
            std::time::Duration::from_millis(250),
        )
        .is_ok();
    }
    false
}

#[tauri::command]
fn get_dev_server_status(state: State<'_, AppState>) -> DevServerStatus {
    let mut guard = state.dev_server.lock().unwrap();
    let proc_running = if let Some(child) = guard.as_mut() {
        match child.try_wait() {
            Ok(Some(_)) => {
                *guard = None;
                false
            }
            Ok(None) => true,
            Err(_) => false,
        }
    } else {
        false
    };
    let ready = is_dev_server_ready();
    DevServerStatus {
        running: proc_running || ready,
        ready,
        url: "http://127.0.0.1:4321/".into(),
    }
}

#[tauri::command]
fn start_dev_server(state: State<'_, AppState>) -> Result<DevServerStatus, String> {
    if is_dev_server_ready() {
        return Ok(DevServerStatus {
            running: true,
            ready: true,
            url: "http://127.0.0.1:4321/".into(),
        });
    }
    let root = state.workspace.lock().unwrap().clone();
    let mut guard = state.dev_server.lock().unwrap();
    if let Some(child) = guard.as_mut() {
        if matches!(child.try_wait(), Ok(None)) {
            return Ok(DevServerStatus {
                running: true,
                ready: false,
                url: "http://127.0.0.1:4321/".into(),
            });
        }
    }

    let mut cmd = new_command("cmd");
    cmd.args(["/C", "pnpm dev --host 127.0.0.1 --port 4321"])
        .current_dir(&root)
        .env("ASTRO_TELEMETRY_DISABLED", "1")
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let child = cmd
        .spawn()
        .map_err(|e| format!("启动本地预览服务失败: {e}"))?;
    *guard = Some(child);

    Ok(DevServerStatus {
        running: true,
        ready: false,
        url: "http://127.0.0.1:4321/".into(),
    })
}

#[tauri::command]
fn stop_dev_server(state: State<'_, AppState>) -> DevServerStatus {
    let mut guard = state.dev_server.lock().unwrap();
    kill_dev_server_inner(&mut guard);
    DevServerStatus {
        running: false,
        ready: false,
        url: "http://127.0.0.1:4321/".into(),
    }
}

#[tauri::command]
fn open_external(target: String) -> Result<(), String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("无效目标".into());
    }
    #[cfg(windows)]
    {
        new_command("cmd")
            .args(["/C", "start", "", trimmed])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn percent_decode_path(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex_str) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex_str, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("ico") => "image/x-icon",
        Some("avif") => "image/avif",
        _ => "application/octet-stream",
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_ws = detect_initial_workspace();

    let app = tauri::Builder::default()
        .manage(AppState {
            workspace: Mutex::new(initial_ws),
            dev_server: Mutex::new(None),
        })
        .register_uri_scheme_protocol("twilight", |ctx, req| {
            let raw_path = req.uri().path().trim_start_matches('/');
            let decoded = percent_decode_path(raw_path);
            let app_handle = ctx.app_handle();
            let state = app_handle.state::<AppState>();
            let root = state.workspace.lock().unwrap().clone();

            // 支持 public/... 与 __content__/...（用于预览相册/日记/项目目录里的相对本地图片）
            let resolved = if let Some(rel_content) = decoded.strip_prefix("__content__/") {
                safe_join_inside(&root.join("src").join("content"), rel_content)
            } else {
                safe_join_inside(&root.join("public"), &decoded)
            };

            if let Ok(file_path) = resolved {
                if file_path.is_file() {
                    if let Ok(bytes) = fs::read(&file_path) {
                        return tauri::http::Response::builder()
                            .status(200)
                            .header("Content-Type", mime_for_path(&file_path))
                            .header("Access-Control-Allow-Origin", "*")
                            .body(bytes)
                            .unwrap();
                    }
                }
            }
            tauri::http::Response::builder()
                .status(404)
                .body(Vec::new())
                .unwrap()
        })
        .invoke_handler(tauri::generate_handler![
            get_workspace,
            set_workspace,
            pick_workspace,
            list_posts,
            get_post,
            save_post,
            delete_post,
            import_local_markdown,
            reorder_posts,
            render_markdown,
            upload_image,
            get_settings,
            save_settings,
            save_about,
            get_page_config,
            save_page_config,
            list_content_collection,
            save_content_item,
            delete_content_item,
            reorder_content_collection,
            git_status,
            run_build,
            publish_blog,
            get_dev_server_status,
            start_dev_server,
            stop_dev_server,
            open_external,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Twilight Studio");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<AppState>();
            let mut guard = state.dev_server.lock().unwrap();
            kill_dev_server_inner(&mut guard);
        }
    });
}
