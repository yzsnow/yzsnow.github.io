import { visit } from "unist-util-visit";

const NON_NEW_TAB_PROTOCOLS = /^(mailto:|tel:|sms:|javascript:|data:|blob:)/i;

function shouldOpenInNewTab(href, className) {
    if (typeof href !== "string") return false;
    const trimmed = href.trim();
    if (!trimmed || trimmed.startsWith("#")) return false;
    if (NON_NEW_TAB_PROTOCOLS.test(trimmed)) return false;

    const classes = Array.isArray(className)
        ? className
        : typeof className === "string"
            ? className.split(/\s+/)
            : [];
    if (classes.includes("anchor")) return false;

    return true;
}

function mergeRelTokens(existingRel, requiredTokens) {
    const tokens = Array.isArray(existingRel)
        ? existingRel.flatMap((item) => String(item).split(/\s+/))
        : typeof existingRel === "string"
            ? existingRel.split(/\s+/)
            : [];
    const merged = new Set(tokens.filter(Boolean));
    for (const token of requiredTokens) {
        merged.add(token);
    }
    return Array.from(merged);
}

/**
 * Rehype plugin that opens article links in a new browser tab
 * while keeping in-page hash anchors and non-navigational protocols intact.
 */
export function rehypeExternalLinks() {
    return (tree) => {
        visit(tree, "element", (node) => {
            if (node.tagName !== "a") return;
            const properties = (node.properties = node.properties || {});
            if (!shouldOpenInNewTab(properties.href, properties.className)) return;

            if (!properties.target) {
                properties.target = "_blank";
            }

            if (properties.target === "_blank") {
                properties.rel = mergeRelTokens(properties.rel, [
                    "noopener",
                    "noreferrer",
                ]);
            }
        });
    };
}
