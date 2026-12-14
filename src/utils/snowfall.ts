const STORAGE_KEY = "twilight-snow-enabled";
const CANVAS_ID = "twilight-snow-canvas";
const TOGGLE_EVENT = "twilight:snow-toggle";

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
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.floor(this.width * this.dpr);
        this.canvas.height = Math.floor(this.height * this.dpr);
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    private createFlake(fromTop: boolean): Flake {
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

        return {
            x: Math.random() * this.width,
            y: fromTop ? -radius * 2 - Math.random() * 60 : Math.random() * this.height,
            radius,
            speedY,
            driftX: (Math.random() - 0.42) * 10,
            swayAmp: 12 + Math.random() * 22,
            swaySpeed: 0.55 + Math.random() * 0.85,
            phase: Math.random() * Math.PI * 2,
            opacity,
            layer,
        };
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
        const canvas = this.canvas;
        if (canvas) {
            canvas.style.opacity = "0";
            window.setTimeout(() => {
                if (!this.running && canvas.parentNode) {
                    canvas.parentNode.removeChild(canvas);
                }
            }, 520);
        }
        this.canvas = null;
        this.ctx = null;
        this.flakes = [];
    }

    private animate(now: number): void {
        if (!this.running || !this.ctx || !this.canvas) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
        this.lastTime = now;
        const t = now / 1000;

        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        const baseRgb = this.isDark ? "240, 248, 255" : "130, 172, 224";
        const coreRgb = this.isDark ? "255, 255, 255" : "255, 255, 255";

        for (let i = 0; i < this.flakes.length; i++) {
            const f = this.flakes[i];
            f.y += f.speedY * dt;
            f.x += (f.driftX + Math.sin(t * f.swaySpeed + f.phase) * f.swayAmp) * dt;

            if (f.y - f.radius * 2 > this.height) {
                this.flakes[i] = this.createFlake(true);
                continue;
            }
            if (f.x < -20) f.x = this.width + 20;
            else if (f.x > this.width + 20) f.x = -20;

            const alpha = this.isDark ? f.opacity : f.opacity * 0.72;
            if (f.layer === 2) {
                const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.radius * 2.1);
                grad.addColorStop(0, `rgba(${coreRgb}, ${alpha})`);
                grad.addColorStop(0.45, `rgba(${baseRgb}, ${alpha * 0.65})`);
                grad.addColorStop(1, `rgba(${baseRgb}, 0)`);
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.radius * 2.1, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillStyle = `rgba(${baseRgb}, ${alpha})`;
                ctx.beginPath();
                ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
                ctx.fill();
            }
        }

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
