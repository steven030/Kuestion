// Kuestion — lógica del quiz
const CONFIG = {
    tiempoPorPregunta: 20,   // segundos
    avisoSonido: 5,          // segundos finales con "tick"
    notaAprobacion: 0.7,     // 70 % para aprobar
    claveRecord: "kuestion-record"
};

const LETRAS = ["A", "B", "C", "D"];

const estado = {
    banco: [],          // todas las preguntas de data.json
    preguntas: [],      // preguntas de la partida actual
    indice: 0,
    puntos: 0,
    respondida: false,
    errores: [],
    temporizador: null,
    restante: 0
};

const $ = (id) => document.getElementById(id);
const tick = new Audio("tick.mp3");

// ---------- utilidades ----------
function mezclar(lista) {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
}

function el(tag, clase, texto) {
    const nodo = document.createElement(tag);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

function leerRecord() {
    try { return JSON.parse(localStorage.getItem(CONFIG.claveRecord)) || null; }
    catch { return null; }
}

function guardarRecord(porcentaje, puntos, total) {
    const actual = leerRecord();
    if (!actual || porcentaje > actual.porcentaje) {
        try {
            localStorage.setItem(CONFIG.claveRecord, JSON.stringify({ porcentaje, puntos, total }));
        } catch { /* almacenamiento no disponible */ }
        return true;
    }
    return false;
}

function mostrar(pantalla) {
    for (const id of ["pantalla-inicio", "pantalla-cargando", "pantalla-quiz", "pantalla-resultado"]) {
        $(id).hidden = id !== pantalla;
    }
}

// ---------- banco local ----------
async function cargarBancoLocal() {
    const res = await fetch("./data.json");
    if (!res.ok) throw new Error("No se pudo cargar data.json");
    const data = await res.json();
    estado.banco = data.preguntas.map((p) => ({
        pregunta: p.question,
        opciones: LETRAS.map((l) => p[l]),
        correcta: p[p.answer],
        categoria: "Banco local"
    }));
    $("total-banco").textContent = estado.banco.length;
}

function preguntasLocales(cantidad) {
    return mezclar(estado.banco).slice(0, Math.min(cantidad, estado.banco.length));
}

// ---------- preguntas de la web (Open Trivia DB) ----------
const OPENTDB = "https://opentdb.com/api.php";
const OPENTDB_TOKEN = "https://opentdb.com/api_token.php";
const CLAVE_TOKEN = "kuestion-opentdb-token";
const DIFICULTAD = { easy: "Fácil", medium: "Media", hard: "Difícil" };
const CATEGORIAS = {
    "General Knowledge": "Cultura general", "Books": "Libros", "Film": "Cine", "Music": "Música",
    "Musicals & Theatres": "Teatro y musicales", "Television": "Televisión", "Video Games": "Videojuegos",
    "Board Games": "Juegos de mesa", "Science & Nature": "Ciencia y naturaleza", "Computers": "Informática",
    "Mathematics": "Matemáticas", "Mythology": "Mitología", "Sports": "Deportes", "Geography": "Geografía",
    "History": "Historia", "Politics": "Política", "Art": "Arte", "Celebrities": "Celebridades",
    "Animals": "Animales", "Vehicles": "Vehículos", "Comics": "Cómics", "Gadgets": "Tecnología y gadgets",
    "Japanese Anime & Manga": "Anime y manga", "Cartoon & Animations": "Dibujos animados"
};
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Open Trivia DB permite 1 consulta cada 5 s por IP
let ultimaConsulta = 0;
async function consultarOpenTDB(url) {
    const espera = ultimaConsulta + 5100 - Date.now();
    if (espera > 0) await esperar(espera);
    ultimaConsulta = Date.now();
    let res;
    try { res = await fetch(url); } catch { throw new Error("sin conexión a internet"); }
    if (!res.ok) throw new Error(`Open Trivia DB respondió ${res.status}`);
    return res.json();
}

async function obtenerToken(renovar = false) {
    let token = null;
    try { token = localStorage.getItem(CLAVE_TOKEN); } catch {}
    if (token && !renovar) return token;
    const url = token && renovar
        ? `${OPENTDB_TOKEN}?command=reset&token=${token}`
        : `${OPENTDB_TOKEN}?command=request`;
    const data = await consultarOpenTDB(url);
    token = data.token;
    try { localStorage.setItem(CLAVE_TOKEN, token); } catch {}
    return token;
}

async function preguntasWeb(cantidad, categoria, dificultad) {
    // el token evita que se repitan preguntas entre partidas
    let token = null;
    try { token = await obtenerToken(); } catch { /* se juega sin token */ }

    const params = (conToken) => {
        const p = new URLSearchParams({ amount: cantidad, type: "multiple", encode: "url3986" });
        if (categoria) p.set("category", categoria);
        if (dificultad) p.set("difficulty", dificultad);
        if (conToken && token) p.set("token", token);
        return `${OPENTDB}?${p}`;
    };

    for (let intento = 0; intento < 3; intento++) {
        const data = await consultarOpenTDB(params(true));
        const codigo = data.response_code;
        if (codigo === 0) {
            const d = (s) => decodeURIComponent(s);
            return data.results.map((r) => ({
                pregunta: d(r.question),
                opciones: [d(r.correct_answer), ...r.incorrect_answers.map(d)],
                correcta: d(r.correct_answer),
                categoria: (() => { const c = d(r.category).replace(/^(Entertainment|Science): /, ""); return CATEGORIAS[c] || c; })(),
                dificultad: DIFICULTAD[r.difficulty] || ""
            }));
        }
        if (codigo === 3) { token = await obtenerToken(true).catch(() => null); continue; }  // token vencido
        if (codigo === 4) { token = await obtenerToken(true).catch(() => null); continue; }  // ya viste todas: reinicia
        if (codigo === 5) continue;                                                           // límite de consultas
        if (codigo === 1) throw new Error("No hay suficientes preguntas con esa categoría y dificultad. Prueba con menos preguntas u otra dificultad.");
        throw new Error(`Open Trivia DB devolvió el código ${codigo}`);
    }
    throw new Error("Open Trivia DB no respondió a tiempo");
}

// ---------- traducción automática (MyMemory) ----------
const SEP = " ||| ";
let cuotaAgotada = false;

async function traducirTexto(texto) {
    if (cuotaAgotada) return null;
    const url = `https://api.mymemory.translated.net/get?langpair=en|es&q=${encodeURIComponent(texto)}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.quotaFinished || data.responseStatus === 429) { cuotaAgotada = true; return null; }
    if (Number(data.responseStatus) !== 200) return null;
    const area = document.createElement("textarea");   // decodifica entidades HTML
    area.innerHTML = data.responseData.translatedText;
    return area.value;
}

async function traducirPregunta(p) {
    const original = [p.pregunta, ...p.opciones];
    try {
        const traducido = await traducirTexto(original.join(SEP));
        const partes = traducido ? traducido.split(/\s*\|\|\|\s*/).map((s) => s.trim()) : [];
        if (partes.length !== original.length || partes.some((s) => !s)) return p;  // se queda en inglés
        const indiceCorrecta = p.opciones.indexOf(p.correcta);
        const opciones = partes.slice(1);
        if (new Set(opciones).size !== opciones.length) return p;  // dos opciones iguales: mejor en inglés
        return { ...p, pregunta: partes[0], opciones, correcta: opciones[indiceCorrecta], original: p.pregunta };
    } catch {
        return p;
    }
}

async function traducirTodas(preguntas) {
    const resultado = [];
    for (let i = 0; i < preguntas.length; i += 4) {          // de 4 en 4 para no saturar la API
        $("cargando-texto").textContent = `Traduciendo preguntas… ${Math.min(i + 4, preguntas.length)}/${preguntas.length}`;
        resultado.push(...await Promise.all(preguntas.slice(i, i + 4).map(traducirPregunta)));
    }
    return resultado;
}

// ---------- partida ----------
function actualizarOpcionesInicio() {
    const web = document.querySelector("input[name=fuente]:checked").value === "web";
    $("opciones-web").hidden = !web;
}

async function iniciarQuiz() {
    // desbloquea el audio en móviles; si falla, el quiz sigue igual
    tick.play().then(() => { tick.pause(); tick.currentTime = 0; }).catch(() => {});

    const cantidad = Number(document.querySelector("input[name=cantidad]:checked").value);
    const fuente = document.querySelector("input[name=fuente]:checked").value;
    $("aviso").hidden = true;
    let preguntas;

    if (fuente === "web") {
        mostrar("pantalla-cargando");
        $("cargando-texto").textContent = "Buscando preguntas en la web…";
        try {
            preguntas = await preguntasWeb(cantidad, $("categoria").value, $("dificultad").value);
            if ($("traducir").checked) {
                preguntas = await traducirTodas(preguntas);
                const sinTraducir = preguntas.filter((p) => !p.original).length;
                if (sinTraducir) {
                    avisar(cuotaAgotada
                        ? "Se acabó la cuota diaria gratuita de traducción: algunas preguntas aparecen en inglés."
                        : `${sinTraducir} pregunta(s) no se pudieron traducir y aparecen en inglés.`);
                }
            }
        } catch (err) {
            console.error(err);
            if (!estado.banco.length) {
                mostrar("pantalla-inicio");
                avisar(`${err.message}. Tampoco se pudo cargar el banco local.`);
                return;
            }
            preguntas = preguntasLocales(cantidad);
            avisar(`No se pudieron traer preguntas de la web (${err.message}). Se usa el banco local.`);
        }
    } else {
        preguntas = preguntasLocales(cantidad);
    }

    estado.preguntas = preguntas.map((p) => ({ ...p, opciones: mezclar(p.opciones) }));
    estado.indice = 0;
    estado.puntos = 0;
    estado.errores = [];

    mostrar("pantalla-quiz");
    mostrarPregunta();
}

function avisar(texto) {
    $("aviso").textContent = texto;
    $("aviso").hidden = false;
}

function mostrarPregunta() {
    const p = estado.preguntas[estado.indice];
    const total = estado.preguntas.length;
    estado.respondida = false;

    $("progreso-texto").textContent = `Pregunta ${estado.indice + 1} de ${total}`;
    $("puntos-texto").textContent = `${estado.puntos} pts`;
    $("progreso-barra").style.width = `${(estado.indice / total) * 100}%`;
    $("question").textContent = p.pregunta;
    $("question").title = p.original ? `Original: ${p.original}` : "";
    $("etiqueta").textContent = [p.categoria, p.dificultad].filter(Boolean).join(" · ");
    $("feedback").textContent = "";
    $("feedback").className = "feedback";
    $("next-btn").hidden = true;

    const contenedor = $("r-container");
    contenedor.replaceChildren();
    p.opciones.forEach((texto, i) => {
        const boton = el("button", "option");
        boton.type = "button";
        boton.append(el("span", "letra", LETRAS[i]), el("span", "texto", texto));
        boton.addEventListener("click", () => responder(i));
        contenedor.append(boton);
    });

    iniciarTemporizador();
}

function responder(elegida) {
    if (estado.respondida) return;
    estado.respondida = true;
    detenerTemporizador();

    const p = estado.preguntas[estado.indice];
    const botones = $("r-container").querySelectorAll(".option");
    const acierto = elegida !== null && p.opciones[elegida] === p.correcta;

    botones.forEach((b, i) => {
        b.disabled = true;
        if (p.opciones[i] === p.correcta) b.classList.add("correcta");
        else if (i === elegida) b.classList.add("incorrecta");
        else b.classList.add("atenuada");
    });

    const fb = $("feedback");
    if (acierto) {
        estado.puntos++;
        fb.textContent = "¡Correcto!";
        fb.classList.add("ok");
    } else {
        fb.textContent = elegida === null ? "¡Se acabó el tiempo!" : "Incorrecto";
        fb.classList.add("mal");
        estado.errores.push({
            pregunta: p.pregunta,
            tuya: elegida === null ? "Sin respuesta" : p.opciones[elegida],
            correcta: p.correcta
        });
    }
    $("puntos-texto").textContent = `${estado.puntos} pts`;

    const ultima = estado.indice >= estado.preguntas.length - 1;
    const siguiente = $("next-btn");
    siguiente.textContent = ultima ? "Ver resultados" : "Siguiente →";
    siguiente.hidden = false;
    siguiente.focus();
}

function avanzar() {
    if (!estado.respondida) return;
    if (estado.indice >= estado.preguntas.length - 1) {
        mostrarResultado();
    } else {
        estado.indice++;
        mostrarPregunta();
    }
}

// ---------- temporizador ----------
function colorInterpolado(factor) {
    const ini = { r: 108, g: 92, b: 231 };  // morado
    const fin = { r: 255, g: 71, b: 87 };   // rojo
    const c = (k) => Math.round(ini[k] + (fin[k] - ini[k]) * factor);
    return `rgb(${c("r")}, ${c("g")}, ${c("b")})`;
}

function iniciarTemporizador() {
    detenerTemporizador();
    const total = CONFIG.tiempoPorPregunta * 1000;
    const inicio = performance.now();
    let ultimoSegundo = CONFIG.tiempoPorPregunta;
    const barra = $("timer-bar");

    const paso = () => {
        const transcurrido = performance.now() - inicio;
        const factor = Math.min(transcurrido / total, 1);
        const segundos = Math.ceil((total - transcurrido) / 1000);

        barra.style.width = `${(1 - factor) * 100}%`;
        barra.style.backgroundColor = colorInterpolado(factor);
        $("timer-texto").textContent = `${Math.max(segundos, 0)}s`;

        if (segundos < ultimoSegundo) {
            ultimoSegundo = segundos;
            if (segundos > 0 && segundos <= CONFIG.avisoSonido) {
                tick.currentTime = 0;
                tick.play().catch(() => {});
            }
        }

        if (factor >= 1) {
            estado.temporizador = null;
            responder(null);
        } else {
            estado.temporizador = requestAnimationFrame(paso);
        }
    };
    estado.temporizador = requestAnimationFrame(paso);
}

function detenerTemporizador() {
    if (estado.temporizador) cancelAnimationFrame(estado.temporizador);
    estado.temporizador = null;
}

// ---------- resultado ----------
function mostrarResultado() {
    detenerTemporizador();
    $("aviso").hidden = true;
    mostrar("pantalla-resultado");

    const total = estado.preguntas.length;
    const porcentaje = Math.round((estado.puntos / total) * 100);
    const aprobado = estado.puntos / total >= CONFIG.notaAprobacion;
    const nuevoRecord = guardarRecord(porcentaje, estado.puntos, total);

    $("resultado-titulo").textContent = porcentaje === 100 ? "¡Perfecto!"
        : aprobado ? "¡Quiz aprobado!" : "Quiz no aprobado";
    $("resultado-titulo").className = aprobado ? "title" : "title-bad";
    $("resultado-sub").textContent = aprobado
        ? "¡Buen trabajo!"
        : `Necesitas ${Math.round(CONFIG.notaAprobacion * 100)} % para aprobar. ¡Inténtalo de nuevo!`;

    const caja = $("resultado-caja");
    caja.className = aprobado ? "result" : "result-bad";
    caja.replaceChildren(
        el("h2", "", `${estado.puntos} / ${total}`),
        el("p", "", `${porcentaje} % de aciertos`)
    );

    const record = leerRecord();
    $("record").textContent = nuevoRecord
        ? "🏆 ¡Nuevo récord personal!"
        : record ? `Tu récord: ${record.porcentaje} % (${record.puntos}/${record.total})` : "";

    const lista = $("repaso-lista");
    lista.replaceChildren();
    $("repaso").hidden = estado.errores.length === 0;
    estado.errores.forEach((e) => {
        const item = el("li", "repaso-item");
        item.append(
            el("p", "repaso-pregunta", e.pregunta),
            el("p", "repaso-tuya", `Tu respuesta: ${e.tuya}`),
            el("p", "repaso-correcta", `Correcta: ${e.correcta}`)
        );
        lista.append(item);
    });
}

// ---------- eventos ----------
$("start-btn").addEventListener("click", iniciarQuiz);
$("next-btn").addEventListener("click", avanzar);
$("retry-btn").addEventListener("click", iniciarQuiz);
$("home-btn").addEventListener("click", () => mostrar("pantalla-inicio"));
document.querySelectorAll("input[name=fuente]").forEach((r) => r.addEventListener("change", actualizarOpcionesInicio));
actualizarOpcionesInicio();

document.addEventListener("keydown", (e) => {
    if ($("pantalla-quiz").hidden) return;
    const tecla = e.key.toUpperCase();
    const pos = LETRAS.indexOf(tecla) !== -1 ? LETRAS.indexOf(tecla) : ["1", "2", "3", "4"].indexOf(tecla);
    if (pos !== -1 && !estado.respondida) {
        e.preventDefault();
        responder(pos);
    } else if (e.key === "Enter" && estado.respondida && document.activeElement !== $("next-btn")) {
        avanzar();
    }
});

cargarBancoLocal().catch((err) => {
    console.error(err);
    const local = document.querySelector("input[name=fuente][value=local]");
    local.disabled = true;
    $("total-banco").textContent = "0 (no disponible)";
});
