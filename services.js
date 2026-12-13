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
    for (const id of ["pantalla-inicio", "pantalla-quiz", "pantalla-resultado"]) {
        $(id).hidden = id !== pantalla;
    }
}

// ---------- carga ----------
async function cargarPreguntas() {
    const res = await fetch("./data.json");
    if (!res.ok) throw new Error("No se pudo cargar data.json");
    const data = await res.json();
    if (data.titulo) $("subtitulo").textContent = data.titulo;
    estado.banco = data.preguntas.map((p) => ({
        pregunta: p.question,
        opciones: LETRAS.map((l) => p[l]),
        correcta: p[p.answer]
    }));
    $("total-banco").textContent = estado.banco.length;
    $("start-btn").disabled = false;
}

// ---------- partida ----------
function iniciarQuiz() {
    // desbloquea el audio en móviles; si falla, el quiz sigue igual
    tick.play().then(() => { tick.pause(); tick.currentTime = 0; }).catch(() => {});

    const cantidad = Number(document.querySelector("input[name=cantidad]:checked").value);
    estado.preguntas = mezclar(estado.banco)
        .slice(0, Math.min(cantidad, estado.banco.length))
        .map((p) => ({ ...p, opciones: mezclar(p.opciones) }));
    estado.indice = 0;
    estado.puntos = 0;
    estado.errores = [];

    mostrar("pantalla-quiz");
    mostrarPregunta();
}

function mostrarPregunta() {
    const p = estado.preguntas[estado.indice];
    const total = estado.preguntas.length;
    estado.respondida = false;

    $("progreso-texto").textContent = `Pregunta ${estado.indice + 1} de ${total}`;
    $("puntos-texto").textContent = `${estado.puntos} pts`;
    $("progreso-barra").style.width = `${(estado.indice / total) * 100}%`;
    $("question").textContent = p.pregunta;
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

cargarPreguntas().catch((err) => {
    console.error(err);
    $("error-carga").hidden = false;
});
