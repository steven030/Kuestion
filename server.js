const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

// Solo se sirven estos archivos públicos
const PUBLICOS = new Set(["index.html", "page.css", "services.js", "data.json", "tick.mp3"]);

const mimeTypes = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".mp3": "audio/mpeg"
};

const server = http.createServer((req, res) => {
    let nombre;
    try {
        nombre = decodeURIComponent(new URL(req.url, "http://localhost").pathname).replace(/^\/+/, "");
    } catch {
        res.writeHead(400);
        return res.end("Solicitud inválida");
    }
    if (nombre === "") nombre = "index.html";

    if (!PUBLICOS.has(nombre)) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Archivo no encontrado");
    }

    fs.readFile(path.join(ROOT, nombre), (err, content) => {
        if (err) {
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
            return res.end("Error del servidor");
        }
        res.writeHead(200, { "Content-Type": mimeTypes[path.extname(nombre)] || "application/octet-stream" });
        res.end(content);
    });
});

server.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
});
