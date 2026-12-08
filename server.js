/*
    Skidleaks server
    Serves the static site from src/ and provides an anonymous pastebin:

      POST /api/pastes            create a paste -> { id, url, rawUrl, expiresAt }
      GET  /pastes                new-paste form
      GET  /pastes/<id>           view a paste (HTML, escaped)
      GET  /pastes/raw/<id>       view a paste (raw text/plain)

    No login and no dependencies — Node >= 18 only.

    Config (environment):
      PORT             listen port (default 3000)
      HOST             listen host (default 0.0.0.0)
      DATA_DIR         paste storage dir (default ./data/pastes)
      MAX_PASTE_BYTES  max paste size in bytes (default 65536)
      TRUST_PROXY      set to 1 when behind Cloudflare/a proxy so rate
                       limiting uses X-Forwarded-For instead of the proxy IP
*/

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const SRC_DIR = path.join(__dirname, "src");
const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const ID_LENGTH = 8;
const ALLOWED_EXPIRY_SECONDS = [null, 3600, 86400, 604800, 2592000];

function parsePositiveInt(value, fallback) {
    const n = parseInt(value, 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

class SlidingWindowLimiter {
    constructor(maxRequests, windowMs) {
        this.maxRequests = maxRequests;
        this.windowMs = windowMs;
        this.hits = new Map();
    }

    check(key) {
        const now = Date.now();
        const cutoff = now - this.windowMs;
        let timestamps = this.hits.get(key) || [];

        timestamps = timestamps.filter((t) => t > cutoff);

        if (timestamps.length >= this.maxRequests) {
            this.hits.set(key, timestamps);
            return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((timestamps[0] + this.windowMs - now) / 1000)) };
        }

        timestamps.push(now);
        this.hits.set(key, timestamps);
        return { allowed: true, retryAfterSeconds: 0 };
    }

    prune() {
        const cutoff = Date.now() - this.windowMs;
        for (const [key, timestamps] of this.hits) {
            const kept = timestamps.filter((t) => t > cutoff);
            if (kept.length === 0) {
                this.hits.delete(key);
            } else {
                this.hits.set(key, kept);
            }
        }
    }
}

function escapeHtml(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function generateId() {
    const bytes = crypto.randomBytes(ID_LENGTH);
    let id = "";
    for (let i = 0; i < ID_LENGTH; i++) {
        id += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
    }
    return id;
}

function getClientIp(req) {
    if (process.env.TRUST_PROXY === "1") {
        const forwarded = req.headers["x-forwarded-for"];
        if (typeof forwarded === "string" && forwarded.trim() !== "") {
            return forwarded.split(",")[0].trim();
        }
    }
    const addr = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : "unknown";
    return addr.startsWith("::ffff:") ? addr.slice(7) : addr;
}

function readRequestBody(req, limitBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;

        req.on("data", (chunk) => {
            total += chunk.length;
            if (total > limitBytes) {
                const err = new Error("Request body too large");
                err.statusCode = 413;
                reject(err);
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
    });
}

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".gif": "image/gif",
};

function securityHeaders() {
    return {
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": [
            "default-src 'self'",
            "base-uri 'self'",
            "frame-ancestors 'none'",
            "form-action 'self'",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com",
            "script-src 'self'",
            "img-src 'self' data:",
            "connect-src 'self'",
        ].join("; "),
    };
}

function createServer(options = {}) {
    const dataDir = options.dataDir || process.env.DATA_DIR || path.join(__dirname, "data", "pastes");
    const maxPasteBytes = options.maxPasteBytes || parsePositiveInt(process.env.MAX_PASTE_BYTES, 65536);

    fs.mkdirSync(dataDir, { recursive: true });

    // Sliding-window rate limits, per client IP.
    const generalLimiter = new SlidingWindowLimiter(options.generalPerMinute || 300, 60 * 1000);
    const createMinuteLimiter = new SlidingWindowLimiter(options.createPerMinute || 10, 60 * 1000);
    const createHourLimiter = new SlidingWindowLimiter(options.createPerHour || 100, 60 * 60 * 1000);
    const readLimiter = new SlidingWindowLimiter(options.readPerMinute || 180, 60 * 1000);
    const limiters = [generalLimiter, createMinuteLimiter, createHourLimiter, readLimiter];

    function pastePaths(id) {
        return {
            content: path.join(dataDir, `${id}.txt`),
            meta: path.join(dataDir, `${id}.json`),
        };
    }

    function deletePaste(id) {
        const paths = pastePaths(id);
        for (const file of [paths.content, paths.meta]) {
            try { fs.unlinkSync(file); } catch (err) { /* already gone */ }
        }
    }

    function readPaste(id) {
        const paths = pastePaths(id);
        let meta;
        try {
            meta = JSON.parse(fs.readFileSync(paths.meta, "utf8"));
        } catch (err) {
            return null;
        }

        if (meta.expiresAt && Date.now() > meta.expiresAt) {
            deletePaste(id);
            return null;
        }

        let content;
        try {
            content = fs.readFileSync(paths.content, "utf8");
        } catch (err) {
            return null;
        }

        return { meta, content };
    }

    function createPaste(content, title, expirySeconds) {
        let id = null;
        let paths = null;

        for (let attempt = 0; attempt < 20; attempt++) {
            const candidate = generateId();
            const candidatePaths = pastePaths(candidate);
            if (!fs.existsSync(candidatePaths.meta) && !fs.existsSync(candidatePaths.content)) {
                id = candidate;
                paths = candidatePaths;
                break;
            }
        }
        if (!id) {
            const err = new Error("Could not allocate a paste ID, try again");
            err.statusCode = 500;
            throw err;
        }

        const now = Date.now();
        const meta = {
            id,
            title: title || "",
            createdAt: now,
            expiresAt: expirySeconds ? now + expirySeconds * 1000 : null,
            size: Buffer.byteLength(content, "utf8"),
            views: 0,
        };

        const tmpContent = `${paths.content}.${process.pid}.tmp`;
        const tmpMeta = `${paths.meta}.${process.pid}.tmp`;
        fs.writeFileSync(tmpContent, content, "utf8");
        fs.renameSync(tmpContent, paths.content);
        fs.writeFileSync(tmpMeta, JSON.stringify(meta), "utf8");
        fs.renameSync(tmpMeta, paths.meta);

        return meta;
    }

    function pruneExpiredPastes() {
        let entries = [];
        try { entries = fs.readdirSync(dataDir); } catch (err) { return; }

        for (const entry of entries) {
            if (!entry.endsWith(".json")) continue;
            const id = entry.slice(0, -".json".length);
            readPaste(id); // readPaste deletes the paste if it has expired
        }
    }

    pruneExpiredPastes();
    const pruneTimer = setInterval(() => {
        for (const limiter of limiters) limiter.prune();
        pruneExpiredPastes();
    }, 60 * 1000);
    pruneTimer.unref();

    function send(req, res, statusCode, body, headers = {}) {
        const isHead = req.method === "HEAD";
        const buffer = Buffer.isBuffer(body) ? body : Buffer.from(String(body), "utf8");

        res.writeHead(statusCode, {
            ...securityHeaders(),
            "Content-Length": buffer.length,
            ...headers,
        });
        res.end(isHead ? undefined : buffer);
    }

    function sendJson(req, res, statusCode, payload, headers = {}) {
        send(req, res, statusCode, JSON.stringify(payload), {
            "Content-Type": "application/json; charset=utf-8",
            ...headers,
        });
    }

    function sendRateLimited(req, res, retryAfterSeconds, asJson) {
        const headers = { "Retry-After": String(retryAfterSeconds) };
        if (asJson) {
            sendJson(req, res, 429, { error: "Rate limit exceeded, try again later" }, headers);
        } else {
            send(req, res, 429, "Rate limit exceeded, try again later\n", {
                "Content-Type": "text/plain; charset=utf-8",
                ...headers,
            });
        }
    }

    function sendNotFound(req, res, asJson) {
        if (asJson) {
            sendJson(req, res, 404, { error: "Paste not found or expired" });
        } else {
            send(req, res, 404, "Paste not found or expired\n", { "Content-Type": "text/plain; charset=utf-8" });
        }
    }

    function serveStatic(req, res, pathname) {
        let relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");

        let decoded;
        try {
            decoded = decodeURIComponent(relative);
        } catch (err) {
            send(req, res, 400, "Bad request\n", { "Content-Type": "text/plain; charset=utf-8" });
            return;
        }

        const filePath = path.resolve(SRC_DIR, `.${path.sep}${decoded}`);
        if (filePath !== SRC_DIR && !filePath.startsWith(SRC_DIR + path.sep)) {
            send(req, res, 403, "Forbidden\n", { "Content-Type": "text/plain; charset=utf-8" });
            return;
        }

        let finalPath = filePath;
        try {
            const stat = fs.statSync(finalPath);
            if (stat.isDirectory()) {
                finalPath = path.join(finalPath, "index.html");
            }
        } catch (err) {
            send(req, res, 404, "Not found\n", { "Content-Type": "text/plain; charset=utf-8" });
            return;
        }

        let data;
        try {
            data = fs.readFileSync(finalPath);
        } catch (err) {
            send(req, res, 404, "Not found\n", { "Content-Type": "text/plain; charset=utf-8" });
            return;
        }

        const ext = path.extname(finalPath).toLowerCase();
        send(req, res, 200, data, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    }

    function renderPasteView(paste) {
        const { meta, content } = paste;
        const title = meta.title ? escapeHtml(meta.title) : `Paste ${escapeHtml(meta.id)}`;
        const created = new Date(meta.createdAt).toISOString().replace("T", " ").slice(0, 19) + " UTC";
        const expires = meta.expiresAt ? new Date(meta.expiresAt).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "never";

        return `<!DOCTYPE html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${title} - Skidleaks Pastes</title>
        <link rel="icon" href="/favicon.svg">
        <style>
            @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono&display=swap');
            :root { color-scheme: dark light; }
            body { font-family: 'JetBrains Mono', monospace; margin: 16px; }
            .meta { opacity: 0.75; font-size: 13px; margin: 8px 0 16px 0; }
            .actions { margin: 12px 0; }
            .actions a, .actions button { margin-right: 10px; font-family: inherit; }
            pre { border-width: thin; border-style: solid; border-radius: 4px; padding: 14px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
        </style>
    </head>
    <body>
        <h1>${title}</h1>
        <p class="meta">Paste ID: ${escapeHtml(meta.id)} | Created: ${created} | Expires: ${expires} | Size: ${meta.size} bytes | Views: ${meta.views}</p>
        <p class="actions">
            <a href="/pastes/raw/${escapeHtml(meta.id)}">Raw</a>
            <button type="button" id="copyBtn">Copy</button>
            <a href="/pastes">New Paste</a>
            <a href="/">Skidleaks</a>
        </p>
        <pre id="paste-content">${escapeHtml(content)}</pre>
        <script src="/js/paste-view.js"></script>
    </body>
</html>
`;
    }

    async function handleCreatePaste(req, res) {
        const clientIp = getClientIp(req);

        const minute = createMinuteLimiter.check(clientIp);
        if (!minute.allowed) return sendRateLimited(req, res, minute.retryAfterSeconds, true);
        const hour = createHourLimiter.check(clientIp);
        if (!hour.allowed) return sendRateLimited(req, res, hour.retryAfterSeconds, true);

        let body;
        try {
            body = await readRequestBody(req, maxPasteBytes + 64 * 1024);
        } catch (err) {
            return sendJson(req, res, err.statusCode || 400, { error: err.message });
        }

        const contentType = String(req.headers["content-type"] || "");
        let fields = {};

        if (contentType.includes("application/json")) {
            try {
                fields = JSON.parse(body);
            } catch (err) {
                return sendJson(req, res, 400, { error: "Invalid JSON body" });
            }
        } else if (contentType.includes("application/x-www-form-urlencoded")) {
            fields = Object.fromEntries(new URLSearchParams(body));
        } else {
            return sendJson(req, res, 415, { error: "Use application/json or application/x-www-form-urlencoded" });
        }

        const content = typeof fields.content === "string" ? fields.content : "";
        if (content.length === 0) {
            return sendJson(req, res, 400, { error: "Paste content is required" });
        }
        if (Buffer.byteLength(content, "utf8") > maxPasteBytes) {
            return sendJson(req, res, 413, { error: `Paste exceeds the ${maxPasteBytes} byte limit` });
        }

        let title = typeof fields.title === "string" ? fields.title.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) : "";

        let expirySeconds = null;
        const rawExpiry = fields.expiry !== undefined ? fields.expiry : fields.expirySeconds;
        if (rawExpiry !== undefined && rawExpiry !== null && rawExpiry !== "" && rawExpiry !== "never") {
            const parsed = parseInt(rawExpiry, 10);
            if (!ALLOWED_EXPIRY_SECONDS.includes(parsed)) {
                return sendJson(req, res, 400, { error: "Expiry must be one of: never, 3600, 86400, 604800, 2592000" });
            }
            expirySeconds = parsed;
        }

        let meta;
        try {
            meta = createPaste(content, title, expirySeconds);
        } catch (err) {
            return sendJson(req, res, err.statusCode || 500, { error: err.message });
        }

        sendJson(req, res, 201, {
            id: meta.id,
            url: `/pastes/${meta.id}`,
            rawUrl: `/pastes/raw/${meta.id}`,
            expiresAt: meta.expiresAt ? new Date(meta.expiresAt).toISOString() : null,
        }, { Location: `/pastes/${meta.id}` });
    }

    const server = http.createServer(async (req, res) => {
        let pathname;
        try {
            pathname = new URL(req.url, "http://localhost").pathname;
        } catch (err) {
            return send(req, res, 400, "Bad request\n", { "Content-Type": "text/plain; charset=utf-8" });
        }

        const isApiRoute = pathname === "/api/pastes";
        const isPasteRoute = pathname === "/pastes" || pathname === "/pastes/" || pathname.startsWith("/pastes/");

        // Rate limit everything paste-related.
        if (isApiRoute || isPasteRoute) {
            const general = generalLimiter.check(getClientIp(req));
            if (!general.allowed) {
                return sendRateLimited(req, res, general.retryAfterSeconds, isApiRoute);
            }
        }

        try {
            if (pathname === "/healthz") {
                if (req.method !== "GET" && req.method !== "HEAD") {
                    return sendJson(req, res, 405, { error: "Method not allowed" }, { Allow: "GET, HEAD" });
                }
                return sendJson(req, res, 200, { ok: true });
            }

            if (isApiRoute) {
                if (req.method !== "POST") {
                    return sendJson(req, res, 405, { error: "Method not allowed" }, { Allow: "POST" });
                }
                return await handleCreatePaste(req, res);
            }

            if (pathname === "/pastes" || pathname === "/pastes/") {
                if (req.method !== "GET" && req.method !== "HEAD") {
                    return send(req, res, 405, "Method not allowed\n", { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
                }
                return serveStatic(req, res, "/pastes.html");
            }

            const rawMatch = pathname.match(/^\/pastes\/raw\/([^/]+)\/?$/);
            if (rawMatch) {
                if (req.method !== "GET" && req.method !== "HEAD") {
                    return send(req, res, 405, "Method not allowed\n", { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
                }

                const read = readLimiter.check(getClientIp(req));
                if (!read.allowed) return sendRateLimited(req, res, read.retryAfterSeconds, false);

                let id;
                try { id = decodeURIComponent(rawMatch[1]); } catch (err) { return sendNotFound(req, res, false); }
                if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return sendNotFound(req, res, false);

                const paste = readPaste(id);
                if (!paste) return sendNotFound(req, res, false);

                return send(req, res, 200, paste.content, {
                    "Content-Type": "text/plain; charset=utf-8",
                    "Content-Disposition": `inline; filename="${id}.txt"`,
                    "Cache-Control": paste.meta.expiresAt ? "private, max-age=300" : "private, max-age=3600",
                });
            }

            const viewMatch = pathname.match(/^\/pastes\/([^/]+)\/?$/);
            if (viewMatch) {
                if (req.method !== "GET" && req.method !== "HEAD") {
                    return send(req, res, 405, "Method not allowed\n", { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
                }

                const read = readLimiter.check(getClientIp(req));
                if (!read.allowed) return sendRateLimited(req, res, read.retryAfterSeconds, false);

                let id;
                try { id = decodeURIComponent(viewMatch[1]); } catch (err) { return sendNotFound(req, res, false); }
                if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) return sendNotFound(req, res, false);

                const paste = readPaste(id);
                if (!paste) return sendNotFound(req, res, false);

                if (req.method === "GET") {
                    paste.meta.views = (paste.meta.views || 0) + 1;
                    try {
                        fs.writeFileSync(pastePaths(id).meta, JSON.stringify(paste.meta), "utf8");
                    } catch (err) { /* view counting is best-effort */ }
                }

                return send(req, res, 200, renderPasteView(paste), {
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "private, no-cache",
                });
            }

            if (req.method !== "GET" && req.method !== "HEAD") {
                return send(req, res, 405, "Method not allowed\n", { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
            }

            return serveStatic(req, res, pathname);
        } catch (err) {
            if (!res.headersSent) {
                send(req, res, 500, "Internal server error\n", { "Content-Type": "text/plain; charset=utf-8" });
            } else {
                res.destroy(err);
            }
        }
    });

    server.on("close", () => clearInterval(pruneTimer));

    return server;
}

if (require.main === module) {
    const port = parsePositiveInt(process.env.PORT, 3000);
    const host = process.env.HOST || "0.0.0.0";
    const server = createServer();

    server.listen(port, host, () => {
        console.log(`Skidleaks listening on http://${host}:${port}`);
    });

    process.on("SIGTERM", () => server.close(() => process.exit(0)));
    process.on("SIGINT", () => server.close(() => process.exit(0)));
}

module.exports = { createServer };
