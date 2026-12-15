const STORAGE_KEY = "twilight-snow-enabled";
const CANVAS_ID = "twilight-snow-canvas";
const TOGGLE_EVENT = "twilight:snow-toggle";
// Snowflakes are soft blurry dots, so a 1x backing store looks the same while using
// up to 4x less memory than a DPR-2 full-screen canvas.
const MAX_DPR = 1;
// Sprite resolution: the sprite is drawn once per theme and scaled with drawImage.
const SPRITE_RADIUS = 16;

interface Flake {
    x: number;
    y: number;
    radius: number;
    speedY: number;
    driftX: number;
    swayAmp: number;
    swaySpeed: number;
    phase: number;
    opacity: number;
    layer: number; // 0: far, 1: mid, 2: near
}

export function isSnowEnabled(): boolean {
    if (typeof window === "undefined") return true;
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored !== null) return stored === "true";
    } catch {
        // ignore storage errors
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        return false;
    }
    return true;
}

export function setSnowEnabled(enabled: boolean): void {
    if (typeof window === "undefined") return;
    try {
        localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
        // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent<boolean>(TOGGLE_EVENT, { detail: enabled }));
}

class SnowfallController {
    private canvas: HTMLCanvasElement | null = null;
    private ctx: CanvasRenderingContext2D | null = null;
    private flakes: Flake[] = [];
    private rafId: number | null = null;
    private running = false;
    private width = 0;
    private height = 0;
    private dpr = 1;
    private lastTime = 0;
    private isDark = true;
    private themeObserver: MutationObserver | null = null;
    private dotSprite: HTMLCanvasElement | null = null;
    private glowSprite: HTMLCanvasElement | null = null;
    private spriteTheme: boolean | null = null;
    private resizeRaf: number | null = null;

    constructor() {
        this.handleResize = this.handleResize.bind(this);
        this.handleVisibility = this.handleVisibility.bind(this);
        this.handleToggleEvent = this.handleToggleEvent.bind(this);
        this.animate = this.animate.bind(this);
    }

    init(): void {
        if (typeof window === "undefined" || typeof document === "undefined") return;
        this.syncTheme();
        this.themeObserver = new MutationObserver(() => this.syncTheme());
        this.themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class"],
        });

        window.addEventListener("resize", this.handleResize, { passive: true });
        document.addEventListener("visibilitychange", this.handleVisibility);
        window.addEventListener(TOGGLE_EVENT, this.handleToggleEvent as EventListener);

        if (isSnowEnabled()) {
            this.start();
        }
    }

    private syncTheme(): void {
        this.isDark = document.documentElement.classList.contains("dark");
    }

    private handleToggleEvent(event: CustomEvent<boolean>): void {
        if (event.detail) {
            this.start();
        } else {
            this.stop();
        }
    }

    private handleVisibility(): void {
        if (!this.running) return;
        if (document.hidden) {
            if (this.rafId !== null) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
        } else if (this.rafId === null) {
            this.lastTime = performance.now();
            this.rafId = requestAnimationFrame(this.animate);
        }
    }

    private handleResize(): void {
        if (!this.canvas || !this.ctx || this.resizeRaf !== null) return;
        // Coalesce resize bursts into a single reallocation per frame.
        this.resizeRaf = requestAnimationFrame(() => {
            this.resizeRaf = null;
            this.applyResize();
        });
    }

    private applyResize(): void {
        if (!this.canvas || !this.ctx) return;
        this.resizeCanvas();
        const targetCount = this.computeFlakeCount();
        while (this.flakes.length < targetCount) {
            this.flakes.push(this.createFlake(false));
        }
        if (this.flakes.length > targetCount) {
            this.flakes.length = targetCount;
        }
    }

    private computeFlakeCount(): number {
        const area = this.width * this.height;
        const raw = Math.round(area / 26000);
        return Math.min(72, Math.max(24, raw));
    }

    private resizeCanvas(): void {
        if (!this.canvas || !this.ctx) return;
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
        const w = Math.floor(this.width * this.dpr);
        const h = Math.floor(this.height * this.dpr);
        // Only reallocate the backing store when the size really changes.
        if (this.canvas.width !== w) this.canvas.width = w;
        if (this.canvas.height !== h) this.canvas.height = h;
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    /** Pre-render the two flake looks once per theme instead of per flake per frame. */
    private ensureSprites(): void {
        if (this.spriteTheme === this.isDark && this.dotSprite && this.glowSprite) return;
        const baseRgb = this.isDark ? "240, 248, 255" : "130, 172, 224";
        const size = SPRITE_RADIUS * 2;

        const dot = this.dotSprite ?? document.createElement("canvas");
        dot.width = dot.height = size;
        const dctx = dot.getContext("2d");
        if (dctx) {
            dctx.clearRect(0, 0, size, size);
            dctx.fillStyle = `rgb(${baseRgb})`;
            dctx.beginPath();
            dctx.arc(SPRITE_RADIUS, SPRITE_RADIUS, SPRITE_RADIUS, 0, Math.PI * 2);
            dctx.fill();
        }

        const glow = this.glowSprite ?? document.createElement("canvas");
        glow.width = glow.height = size;
        const gctx = glow.getContext("2d");
        if (gctx) {
            gctx.clearRect(0, 0, size, size);
            const grad = gctx.createRadialGradient(
                SPRITE_RADIUS, SPRITE_RADIUS, 0,
                SPRITE_RADIUS, SPRITE_RADIUS, SPRITE_RADIUS,
            );
            grad.addColorStop(0, "rgba(255, 255, 255, 1)");
            grad.addColorStop(0.45, `rgba(${baseRgb}, 0.65)`);
            grad.addColorStop(1, `rgba(${baseRgb}, 0)`);
            gctx.fillStyle = grad;
            gctx.fillRect(0, 0, size, size);
        }

        this.dotSprite = dot;
        this.glowSprite = glow;
        this.spriteTheme = this.isDark;
    }

    private createFlake(fromTop: boolean): Flake {
        return this.resetFlake(
            {
                x: 0, y: 0, radius: 0, speedY: 0, driftX: 0,
                swayAmp: 0, swaySpeed: 0, phase: 0, opacity: 0, layer: 0,
            },
            fromTop,
        );
    }

    /** Re-randomise a flake in place so respawning allocates nothing. */
    private resetFlake(f: Flake, fromTop: boolean): Flake {
        const roll = Math.random();
        const layer = roll < 0.45 ? 0 : roll < 0.85 ? 1 : 2;
        const radius =
            layer === 0
                ? 1.1 + Math.random() * 1.1
                : layer === 1
                  ? 2.1 + Math.random() * 1.4
                  : 3.4 + Math.random() * 1.8;
        const speedY =
            layer === 0
                ? 18 + Math.random() * 14
                : layer === 1
                  ? 32 + Math.random() * 20
                  : 48 + Math.random() * 24;
        const opacity =
            layer === 0
                ? 0.28 + Math.random() * 0.25
                : layer === 1
                  ? 0.48 + Math.random() * 0.28
                  : 0.65 + Math.random() * 0.25;

        f.x = Math.random() * this.width;
        f.y = fromTop ? -radius * 2 - Math.random() * 60 : Math.random() * this.height;
        f.radius = radius;
        f.speedY = speedY;
        f.driftX = (Math.random() - 0.42) * 10;
        f.swayAmp = 12 + Math.random() * 22;
        f.swaySpeed = 0.55 + Math.random() * 0.85;
        f.phase = Math.random() * Math.PI * 2;
        f.opacity = opacity;
        f.layer = layer;
        return f;
    }

    start(): void {
        if (this.running || typeof document === "undefined") return;
        let canvas = document.getElementById(CANVAS_ID) as HTMLCanvasElement | null;
        if (!canvas) {
            canvas = document.createElement("canvas");
            canvas.id = CANVAS_ID;
            canvas.setAttribute("aria-hidden", "true");
            canvas.style.cssText =
                "position:fixed;inset:0;pointer-events:none;z-index:45;opacity:0;transition:opacity 500ms ease;";
            document.body.appendChild(canvas);
        }
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        if (!this.ctx) return;

        this.resizeCanvas();
        const count = this.computeFlakeCount();
        this.flakes = Array.from({ length: count }, () => this.createFlake(false));
        this.running = true;
        this.lastTime = performance.now();

        requestAnimationFrame(() => {
            if (this.canvas && this.running) {
                this.canvas.style.opacity = "1";
            }
        });

        if (!document.hidden) {
            this.rafId = requestAnimationFrame(this.animate);
        }
    }

    stop(): void {
        if (!this.running) return;
        this.running = false;
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        if (this.resizeRaf !== null) {
            cancelAnimationFrame(this.resizeRaf);
            this.resizeRaf = null;
        }
        const canvas = this.canvas;
        if (canvas) {
            canvas.style.opacity = "0";
            window.setTimeout(() => {
                if (this.running) return;
                // Shrinking to 0 releases the backing store right away instead of waiting for GC.
                canvas.width = 0;
                canvas.height = 0;
                canvas.parentNode?.removeChild(canvas);
            }, 520);
        }
        this.canvas = null;
        this.ctx = null;
        this.flakes = [];
        this.dotSprite = null;
        this.glowSprite = null;
        this.spriteTheme = null;
    }

    private animate(now: number): void {
        if (!this.running || !this.ctx || !this.canvas) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
        this.lastTime = now;
        const t = now / 1000;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        this.ensureSprites();
        const dot = this.dotSprite;
        const glow = this.glowSprite;
        if (!dot || !glow) return;
        const alphaScale = this.isDark ? 1 : 0.72;

        for (let i = 0; i < this.flakes.length; i++) {
            const f = this.flakes[i];
            f.y += f.speedY * dt;
            f.x += (f.driftX + Math.sin(t * f.swaySpeed + f.phase) * f.swayAmp) * dt;

            if (f.y - f.radius * 2 > this.height) {
                this.resetFlake(f, true);
                continue;
            }
            if (f.x < -20) f.x = this.width + 20;
            else if (f.x > this.width + 20) f.x = -20;

            ctx.globalAlpha = f.opacity * alphaScale;
            const r = f.layer === 2 ? f.radius * 2.1 : f.radius;
            ctx.drawImage(f.layer === 2 ? glow : dot, f.x - r, f.y - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;

        this.rafId = requestAnimationFrame(this.animate);
    }
}

let controller: SnowfallController | null = null;

export function initSnowfall(): void {
    if (typeof window === "undefined") return;
    if (!controller) {
        controller = new SnowfallController();
        controller.init();
    }
}
