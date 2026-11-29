/**
 * LOGICA DEL GIOCO
 *
 * La simulazione avanza a passi fissi di 1/60 s (STEP), indipendentemente
 * dal refresh del monitor: a 60Hz, 120Hz o 30Hz il gioco va alla stessa velocità.
 * Tutte le velocità sono espresse in "pixel per passo".
 */
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const startMenu = document.getElementById('start-menu');
const gameOverScreen = document.getElementById('game-over');
const pauseBtn = document.getElementById('pause-btn');
const gameControls = document.getElementById('game-controls');
const btnAudio = document.getElementById('btnAudio');

canvas.width = 800;
canvas.height = 400;

// Costanti
const STEP = 1000 / 60;        // durata di un passo di simulazione (ms)
const MAX_FRAME_TIME = 100;    // oltre questo delta (tab in background, lag) non recuperiamo
const GROUND_Y = 370;
const START_SPEED = 5;
const MAX_SPEED = 13;
const SECONDS_PER_LEVEL = 30;
const OBSTACLE_SIZE = 40;

// Stato
let gameState = 'START'; // START, LOADING, PLAYING, PAUSED, GAMEOVER
let score = 0;
let time = 0;
let gameSpeed = START_SPEED;
let obstacles = [];
let highScore = Number(localStorage.getItem('dinoHighScore')) || 0;
let level = 1;
let nextLevelScore = 500;
let secondsInLevel = 0;
let msSinceLastSecond = 0;
let distanceSinceSpawn = 0;
let nextGap = 0;
let bgX = 0;
let audioOn = localStorage.getItem('audioOnOff') !== 'false';

// Loop
let rafId = null;
let lastTime = 0;
let accumulator = 0;

const dino = {
    x: 100,
    y: GROUND_Y - 100,
    width: 100,
    height: 100,
    dy: 0,
    jumpForce: 0,
    gravity: 0,
    airFrames: 0,
    isGrounded: true,
    type: 'T-Rex',
    margin: 18,
};

/**
 * Ogni dinosauro è definito da come salta, non da un "peso" astratto:
 *  - jumpHeight: altezza massima del salto (px)
 *  - airFrames:  durata del salto in passi (60 = 1 secondo)
 *  - margin:     riduzione della hitbox su ogni lato (px)
 * Valori calibrati con una simulazione perché la finestra utile per saltare
 * un ostacolo sia simile per tutti (16-22 passi a velocità iniziale).
 * Chi salta più in alto resta anche più a lungo in aria: soffre di più
 * quando gli ostacoli si avvicinano.
 */
const dinoConfig = {
    'T-Rex':         { src: '/img/dino_01.webp', audio: '/audio/dino_01.mp3', jumpHeight: 120, airFrames: 42, margin: 18 },
    'Triceratops':   { src: '/img/dino_02.webp', audio: '/audio/dino_02.mp3', jumpHeight: 115, airFrames: 42, margin: 18 },
    'Brachiosaurus': { src: '/img/dino_03.webp', audio: '/audio/dino_03.mp3', jumpHeight: 110, airFrames: 42, margin: 18 },
    'Velociraptor':  { src: '/img/dino_04.webp', audio: '/audio/dino_04.mp3', jumpHeight: 135, airFrames: 44, margin: 18 },
    'Pterodactyl':   { src: '/img/dino_05.webp', audio: '/audio/dino_05.mp3', jumpHeight: 150, airFrames: 48, margin: 16 },
    'Stegosaurus':   { src: '/img/dino_06.webp', audio: '/audio/dino_06.mp3', jumpHeight: 115, airFrames: 42, margin: 18 },
    'Dilophosaurus': { src: '/img/dino_07.webp', audio: '/audio/dino_07.mp3', jumpHeight: 130, airFrames: 44, margin: 18 },
    'Ankylosaurus':  { src: '/img/dino_08.webp', audio: '/audio/dino_08.mp3', jumpHeight: 105, airFrames: 40, margin: 20 },
    'Spinosaurus':   { src: '/img/dino_09.webp', audio: '/audio/dino_09.mp3', jumpHeight: 125, airFrames: 42, margin: 18 },
    'Diplodocus':    { src: '/img/dino_10.webp', audio: '/audio/dino_10.mp3', jumpHeight: 110, airFrames: 42, margin: 18 },
};

// Immagini
const dinoImg = new Image();
const cactusImg = new Image();
cactusImg.src = '/img/cactus.webp';
const stoneImg = new Image();
stoneImg.src = '/img/stone.webp';
const bgImg = new Image();
bgImg.src = '/img/background.webp';

// Un solo oggetto Audio per dinosauro, creato alla prima partita
const sounds = {};

function fillDinosSelection() {
    const dinoDiv = document.getElementById('char-selection');
    dinoDiv.innerHTML = '';

    Object.entries(dinoConfig).forEach(([dinoType, config]) => {
        const btn = document.createElement('button');
        btn.addEventListener('click', () => startGame(dinoType));
        const img = document.createElement('img');
        img.src = config.src;
        img.alt = dinoType;
        const div = document.createElement('div');
        div.innerText = dinoType;
        btn.appendChild(img);
        btn.appendChild(div);
        dinoDiv.appendChild(btn);
    });
}

fillDinosSelection();

// ---------------------------------------------------------------------------
// Avvio / reset
// ---------------------------------------------------------------------------

function startGame(type) {
    if (gameState === 'LOADING' || gameState === 'PLAYING') return;

    const config = dinoConfig[type];
    dino.type = type;
    dino.margin = config.margin;
    dino.airFrames = config.airFrames;
    // Fisica derivata da altezza e durata del salto (moto parabolico)
    dino.gravity = 8 * config.jumpHeight / (config.airFrames * config.airFrames);
    dino.jumpForce = 4 * config.jumpHeight / config.airFrames;

    if (!sounds[type]) {
        sounds[type] = new Audio(config.audio);
        sounds[type].preload = 'auto';
    }

    if (document.activeElement) document.activeElement.blur();

    // Stessa immagine già caricata (es. "Ricomincia"): parte subito
    if (dinoImg.complete && dinoImg.naturalWidth > 0 && dinoImg.src.endsWith(config.src)) {
        beginRun();
        return;
    }

    gameState = 'LOADING';
    dinoImg.onload = beginRun;
    dinoImg.onerror = () => {
        gameState = 'START';
        alert(`Impossibile caricare l'immagine di ${type}. Riprova.`);
    };
    dinoImg.src = config.src;
}

function beginRun() {
    score = 0;
    time = 0;
    level = 1;
    gameSpeed = START_SPEED;
    nextLevelScore = 500;
    secondsInLevel = 0;
    msSinceLastSecond = 0;
    obstacles = [];
    distanceSinceSpawn = 0;
    nextGap = canvas.width * 0.5; // primo ostacolo dopo un attimo di respiro
    bgX = 0;

    dino.x = 100;
    dino.y = GROUND_Y - dino.height;
    dino.dy = 0;
    dino.isGrounded = true;

    startMenu.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    gameControls.classList.remove('hidden');
    pauseBtn.innerText = '❚❚';

    gameState = 'PLAYING';
    startLoop();
}

function restartGame() {
    gameState = 'GAMEOVER'; // permette a startGame di ripartire
    startGame(dino.type);
}

function showMenu() {
    stopLoop();
    gameState = 'START';
    gameControls.classList.add('hidden');
    gameOverScreen.classList.add('hidden');
    startMenu.classList.remove('hidden');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
}

// ---------------------------------------------------------------------------
// Game loop a timestep fisso
// ---------------------------------------------------------------------------

function startLoop() {
    stopLoop();
    lastTime = performance.now();
    accumulator = 0;
    rafId = requestAnimationFrame(loop);
}

function stopLoop() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
}

function loop(now) {
    const frameTime = Math.min(now - lastTime, MAX_FRAME_TIME);
    lastTime = now;
    accumulator += frameTime;

    while (accumulator >= STEP && gameState === 'PLAYING') {
        step();
        accumulator -= STEP;
    }

    draw();

    if (gameState === 'PLAYING') {
        rafId = requestAnimationFrame(loop);
    } else {
        rafId = null;
    }
}

/** Un passo di simulazione (1/60 s). Nessun disegno qui. */
function step() {
    // Tempo e punteggio
    msSinceLastSecond += STEP;
    if (msSinceLastSecond >= 1000) {
        msSinceLastSecond -= 1000;
        time++;
        score += 5;
        secondsInLevel++;
        if (secondsInLevel >= SECONDS_PER_LEVEL) levelUp();
    }

    // Sfondo
    bgX -= gameSpeed * 0.5;

    // Dinosauro
    dino.dy += dino.gravity;
    dino.y += dino.dy;
    if (dino.y + dino.height > GROUND_Y) {
        dino.y = GROUND_Y - dino.height;
        dino.dy = 0;
        dino.isGrounded = true;
    }

    // Generazione ostacoli a distanza (px), non a frame
    distanceSinceSpawn += gameSpeed;
    if (distanceSinceSpawn >= nextGap) {
        obstacles.push(new Obstacle());
        distanceSinceSpawn = 0;
        nextGap = randomGap();
    }

    // Movimento e collisioni
    const hitbox = {
        x: dino.x + dino.margin,
        y: dino.y + dino.margin,
        w: dino.width - dino.margin * 2,
        h: dino.height - dino.margin * 2,
    };

    for (const obs of obstacles) {
        obs.x -= gameSpeed;
        if (
            hitbox.x < obs.x + obs.width &&
            hitbox.x + hitbox.w > obs.x &&
            hitbox.y < obs.y + obs.height &&
            hitbox.y + hitbox.h > obs.y
        ) {
            endGame();
            return;
        }
    }

    // Rimozione ostacoli usciti dallo schermo (+10 punti ciascuno)
    const before = obstacles.length;
    obstacles = obstacles.filter(obs => obs.x + obs.width >= 0);
    score += (before - obstacles.length) * 10;

    // Aumento difficoltà per punteggio
    if (score >= nextLevelScore) {
        levelUp();
        nextLevelScore += 1000;
    }
}

/**
 * Distanza fino al prossimo ostacolo.
 * Minimo: spazio per un salto completo + atterraggio + un attimo di reazione.
 * Massimo: si riduce con il livello, così il ritmo diventa più serrato e meno prevedibile.
 */
function randomGap() {
    const hitboxWidth = dino.width - dino.margin * 2;
    const minGap = gameSpeed * (dino.airFrames + 12) + OBSTACLE_SIZE + hitboxWidth;
    const maxFactor = Math.max(1.3, 2.5 - (level - 1) * 0.1);
    return minGap * (1 + Math.random() * (maxFactor - 1));
}

function levelUp() {
    level++;
    secondsInLevel = 0;
    gameSpeed = Math.min(gameSpeed + 0.5, MAX_SPEED);
}

class Obstacle {
    constructor() {
        this.img = Math.random() > 0.5 ? cactusImg : stoneImg;
        this.width = OBSTACLE_SIZE;
        this.height = OBSTACLE_SIZE;
        this.x = canvas.width;
        this.y = GROUND_Y - this.height;
    }

    draw() {
        if (this.img.complete && this.img.naturalWidth > 0) {
            ctx.drawImage(this.img, this.x, this.y, this.width, this.height);
        } else {
            ctx.fillStyle = '#888';
            ctx.fillRect(this.x, this.y, this.width, this.height);
        }
    }
}

// ---------------------------------------------------------------------------
// Disegno
// ---------------------------------------------------------------------------

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Sfondo infinito
    if (bgImg.complete && bgImg.naturalWidth > 0) {
        const scaledWidth = bgImg.width * (canvas.height / bgImg.height);
        const offset = bgX % scaledWidth;
        for (let x = offset; x < canvas.width; x += scaledWidth) {
            ctx.drawImage(bgImg, x, 0, scaledWidth, canvas.height);
        }
    }

    // Dinosauro
    if (dinoImg.complete && dinoImg.naturalWidth > 0) {
        ctx.drawImage(dinoImg, dino.x, dino.y, dino.width, dino.height);
    } else {
        ctx.fillStyle = '#333';
        ctx.fillRect(dino.x, dino.y, dino.width, dino.height);
    }

    obstacles.forEach(obs => obs.draw());

    // HUD
    ctx.fillStyle = '#000';
    ctx.font = '20px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`SCORE: ${score} | LVL: ${level}`, 20, 30);
    ctx.textAlign = 'right';
    ctx.fillText(`TIME: ${time}s`, canvas.width - 20, 30);

    if (gameState === 'PAUSED') {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#000';
        ctx.font = '40px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('PAUSA', canvas.width / 2, canvas.height / 2);
    }
}

function endGame() {
    gameState = 'GAMEOVER';
    gameControls.classList.add('hidden');
    if (score > highScore) {
        highScore = score;
        localStorage.setItem('dinoHighScore', highScore);
    }
    document.getElementById('final-stats').innerText = `Punteggio: ${score} | Tempo: ${time}s`;
    document.getElementById('high-score-msg').innerText = `Record: ${highScore}`;
    gameOverScreen.classList.remove('hidden');
}

// ---------------------------------------------------------------------------
// Azioni del giocatore
// ---------------------------------------------------------------------------

function jump() {
    if (gameState !== 'PLAYING' || !dino.isGrounded) return;
    dino.dy = -dino.jumpForce;
    dino.isGrounded = false;
    playAudio();
}

function moveDino(direction) {
    if (gameState !== 'PLAYING') return;
    dino.x = Math.min(Math.max(dino.x + direction * 32, 0), canvas.width - dino.width);
}

function togglePause() {
    if (gameState === 'PLAYING') {
        gameState = 'PAUSED';
        pauseBtn.innerText = '▶';
        // il loop si ferma da solo e disegna la schermata di pausa
    } else if (gameState === 'PAUSED') {
        gameState = 'PLAYING';
        pauseBtn.innerText = '❚❚';
        startLoop();
    }
    pauseBtn.blur();
}

function stopGame() {
    showMenu();
}

function updateAudioButton() {
    btnAudio.innerText = audioOn ? '🔊' : '🔇';
}

function toggleAudio() {
    audioOn = !audioOn;
    localStorage.setItem('audioOnOff', audioOn);
    updateAudioButton();
}

function playAudio() {
    const sound = sounds[dino.type];
    if (!audioOn || !sound) return;
    sound.currentTime = 0;
    sound.playbackRate = 0.8; // più grave
    sound.play().catch(() => { /* bloccato dal browser finché l'utente non interagisce */ });
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

btnAudio.addEventListener('click', toggleAudio);
updateAudioButton();

// Schermo intero. Non disponibile su iPhone (Safari lo consente solo ai video):
// lì i bottoni vengono nascosti.
const gameContainer = document.getElementById('game-container');
const fsButtons = document.querySelectorAll('.fs-toggle');
const fsSupported = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);

function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
}

function toggleFullscreen() {
    if (!fsSupported) return;
    if (isFullscreen()) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        return;
    }
    const request = gameContainer.requestFullscreen || gameContainer.webkitRequestFullscreen;
    Promise.resolve(request.call(gameContainer))
        .then(() => {
            // Su Android blocca l'orizzontale; altrove viene ignorato
            if (screen.orientation && screen.orientation.lock) {
                screen.orientation.lock('landscape').catch(() => {});
            }
        })
        .catch(() => {});
}

function updateFullscreenButtons() {
    fsButtons.forEach(btn => {
        btn.innerText = isFullscreen() ? '✕' : '⛶';
        btn.title = isFullscreen() ? 'Esci da schermo intero (F)' : 'Schermo intero (F)';
    });
}

fsButtons.forEach(btn => {
    if (!fsSupported) {
        btn.classList.add('hidden');
        return;
    }
    btn.addEventListener('click', () => {
        toggleFullscreen();
        btn.blur();
    });
});
document.addEventListener('fullscreenchange', updateFullscreenButtons);
document.addEventListener('webkitfullscreenchange', updateFullscreenButtons);

// Pausa automatica quando la scheda va in background
document.addEventListener('visibilitychange', () => {
    if (document.hidden && gameState === 'PLAYING') togglePause();
});

window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault(); // evita che SPAZIO "clicchi" il bottone col focus
        if (!e.repeat) jump();
    }
    if (e.code === 'ArrowRight') moveDino(1);
    if (e.code === 'ArrowLeft') moveDino(-1);
    if (e.code === 'KeyP') togglePause();
    if (e.code === 'KeyF') toggleFullscreen();

    if (e.code === 'Enter') {
        if (gameState === 'START') startGame('T-Rex');
        else if (gameState === 'GAMEOVER') restartGame();
    }
    if (e.code === 'Escape' && gameState !== 'START') showMenu();
});

// Touch: il salto parte al tocco (nessun ritardo), lo swipe orizzontale sposta il dino.
let touchStartX = 0;
let touchStartY = 0;

canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    touchStartX = e.changedTouches[0].clientX;
    touchStartY = e.changedTouches[0].clientY;
    jump();
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
    e.preventDefault(); // previene lo scroll della pagina
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    const diffX = e.changedTouches[0].clientX - touchStartX;
    const diffY = e.changedTouches[0].clientY - touchStartY;
    if (Math.abs(diffX) > 30 && Math.abs(diffX) > Math.abs(diffY)) {
        moveDino(diffX > 0 ? 1 : -1);
    }
}, { passive: false });

// Trascinamento con il mouse per scorrere la selezione dei personaggi
const slider = document.getElementById('char-selection');
if (slider) {
    let isDown = false;
    let startX;
    let scrollLeft;

    slider.addEventListener('mousedown', (e) => {
        isDown = true;
        slider.style.userSelect = 'none';
        startX = e.pageX - slider.offsetLeft;
        scrollLeft = slider.scrollLeft;
    });

    const release = () => {
        isDown = false;
        slider.style.removeProperty('user-select');
    };
    slider.addEventListener('mouseleave', release);
    slider.addEventListener('mouseup', release);

    slider.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        const x = e.pageX - slider.offsetLeft;
        slider.scrollLeft = scrollLeft - (x - startX) * 2;
    });
}
