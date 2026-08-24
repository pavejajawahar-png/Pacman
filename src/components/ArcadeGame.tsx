"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Point = { x: number; y: number };
type Direction = "up" | "down" | "left" | "right";
type Phase = "ready" | "playing" | "paused" | "level" | "gameover";
type Difficulty = "easy" | "normal" | "hard";
type GhostName = "blinky" | "pinky" | "inky" | "clyde";
type Ghost = Point & { name: GhostName; direction: Direction; frightened: boolean };

const MAZE = [
  "#####################",
  "#.........#.........#",
  "#.###.###.#.###.###.#",
  "#o###.###.#.###.###o#",
  "#...................#",
  "#.###.#.#######.#.###",
  "#.....#...#...#.....#",
  "#####.####.####.#####",
  "    #.#       #.#    ".replaceAll(" ", "#"),
  "#####.# ## ## #.#####",
  "     .  #   #  .     ".replaceAll(" ", "#"),
  "#####.# ##### #.#####",
  "    #.#       #.#    ".replaceAll(" ", "#"),
  "#####.#.#####.#.#####",
  "#.........#.........#",
  "#.###.###.#.###.###.#",
  "#o..#...........#..o#",
  "###.#.#.#######.#.#.#",
  "#.....#...#...#.....#",
  "#.#######.#.#######.#",
  "#...................#",
  "#####################",
];
const HEIGHT = MAZE.length;
const WIDTH = MAZE[0].length;
const START: Point = { x: 10, y: 15 };
const GHOST_STARTS: Record<GhostName, Point> = {
  blinky: { x: 10, y: 9 }, pinky: { x: 9, y: 10 }, inky: { x: 10, y: 10 }, clyde: { x: 11, y: 10 },
};
const GHOST_COLORS: Record<GhostName, string> = { blinky: "red", pinky: "pink", inky: "cyan", clyde: "orange" };
const GHOST_LABELS: Record<GhostName, string> = { blinky: "Blinky", pinky: "Pinky", inky: "Inky", clyde: "Clyde" };
const DIRS: Record<Direction, Point> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const OPPOSITE: Record<Direction, Direction> = { up: "down", down: "up", left: "right", right: "left" };
const DIFFICULTY: Record<Difficulty, { label: string; speed: number; power: number; lives: number }> = {
  easy: { label: "Easy", speed: 0.82, power: 9, lives: 4 }, normal: { label: "Normal", speed: 1, power: 7, lives: 3 }, hard: { label: "Hard", speed: 1.18, power: 5, lives: 2 },
};

function key(point: Point) { return `${point.x},${point.y}`; }
function isOpen(point: Point) { return point.x >= 0 && point.x < WIDTH && point.y >= 0 && point.y < HEIGHT && MAZE[point.y][point.x] !== "#"; }
function distance(a: Point, b: Point) { return Math.abs(a.x - b.x) + Math.abs(a.y - b.y); }
function step(point: Point, direction: Direction): Point {
  const next = { x: point.x + DIRS[direction].x, y: point.y + DIRS[direction].y };
  if (next.x < 0) next.x = WIDTH - 1;
  if (next.x >= WIDTH) next.x = 0;
  return next;
}
function choices(point: Point, direction: Direction) {
  return (["up", "left", "down", "right"] as Direction[]).filter((candidate) => isOpen(step(point, candidate)) && candidate !== OPPOSITE[direction]);
}

function createPellets() {
  const pellets = new Set<string>();
  MAZE.forEach((row, y) => [...row].forEach((cell, x) => { if (cell === "." || cell === "o") pellets.add(key({ x, y })); }));
  return pellets;
}
function createGhosts(): Ghost[] {
  return (Object.keys(GHOST_STARTS) as GhostName[]).map((name) => ({ ...GHOST_STARTS[name], name, direction: "left", frightened: false }));
}

export default function ArcadeGame() {
  const [phase, setPhase] = useState<Phase>("ready");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [pacman, setPacman] = useState<Point>(START);
  const [direction, setDirection] = useState<Direction>("left");
  const [nextDirection, setNextDirection] = useState<Direction>("left");
  const [ghosts, setGhosts] = useState<Ghost[]>(createGhosts);
  const [pellets, setPellets] = useState<Set<string>>(createPellets);
  const [fruit, setFruit] = useState<Point | null>({ x: 10, y: 14 });
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [lives, setLives] = useState(DIFFICULTY.normal.lives);
  const [level, setLevel] = useState(1);
  const [combo, setCombo] = useState(0);
  const [powerTicks, setPowerTicks] = useState(0);
  const [muted, setMuted] = useState(false);
  const [message, setMessage] = useState("READY?");
  const [particles, setParticles] = useState<Array<Point & { id: number; text: string }>>([]);
  const audioRef = useRef<AudioContext | null>(null);
  const tickRef = useRef(0);

  const config = DIFFICULTY[difficulty];
  const pelletCount = pellets.size;
  const boardCells = useMemo(() => {
    const cells: Array<{ x: number; y: number; cell: string }> = [];
    MAZE.forEach((row, y) => [...row].forEach((cell, x) => cells.push({ x, y, cell })));
    return cells;
  }, []);

  useEffect(() => {
    const stored = window.localStorage.getItem("neon-maze-high-score");
    if (stored) {
      // localStorage is a client-only hydration boundary.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHighScore(Number(stored));
    }
  }, []);
  useEffect(() => { if (score > highScore) {
    // Keep the displayed personal best synchronized with the persisted score.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHighScore(score); window.localStorage.setItem("neon-maze-high-score", String(score));
  } }, [score, highScore]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const map: Record<string, Direction> = { ArrowUp: "up", w: "up", W: "up", ArrowDown: "down", s: "down", S: "down", ArrowLeft: "left", a: "left", A: "left", ArrowRight: "right", d: "right", D: "right" };
      if (map[event.key]) { event.preventDefault(); setNextDirection(map[event.key]); if (phase === "ready") setPhase("playing"); }
      if (event.key === " " || event.key === "Escape") { event.preventDefault(); setPhase((current) => current === "playing" ? "paused" : current === "paused" ? "playing" : current); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  const blip = useCallback((frequency: number, duration = 0.06) => {
    if (muted || typeof window === "undefined") return;
    try {
      audioRef.current ??= new AudioContext();
      const oscillator = audioRef.current.createOscillator(); const gain = audioRef.current.createGain();
      oscillator.frequency.value = frequency; oscillator.type = "square"; gain.gain.setValueAtTime(0.035, audioRef.current.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audioRef.current.currentTime + duration);
      oscillator.connect(gain); gain.connect(audioRef.current.destination); oscillator.start(); oscillator.stop(audioRef.current.currentTime + duration);
    } catch { /* Audio is an enhancement; gameplay remains available. */ }
  }, [muted]);

  const addPoints = useCallback((amount: number, point: Point, label: string) => {
    setScore((current) => current + amount); setParticles((current) => [...current.slice(-7), { ...point, id: Date.now(), text: label }]);
    blip(amount > 1000 ? 880 : 440, amount > 1000 ? 0.15 : 0.05);
  }, [blip]);

  const resetRound = useCallback(() => { setPacman(START); setDirection("left"); setNextDirection("left"); setGhosts(createGhosts()); setPowerTicks(0); }, []);
  const restart = useCallback(() => { setLives(config.lives); setLevel(1); setScore(0); setCombo(0); setPellets(createPellets()); setFruit({ x: 10, y: 14 }); resetRound(); setMessage("READY?"); setPhase("ready"); }, [config.lives, resetRound]);
  const start = useCallback(() => { if (phase === "gameover" || phase === "level") restart(); else setPhase("playing"); blip(660, 0.1); }, [blip, phase, restart]);

  const moveGhost = (ghost: Ghost, target: Point, tick: number): Ghost => {
    const possible = choices(ghost, ghost.direction); if (!possible.length) return { ...ghost, direction: OPPOSITE[ghost.direction] };
    let selected = possible[0];
    if (ghost.frightened) selected = possible[tick % possible.length];
    else if (ghost.name === "blinky") selected = possible.reduce((best, candidate) => distance(step(ghost, candidate), target) < distance(step(ghost, best), target) ? candidate : best, possible[0]);
    else if (ghost.name === "pinky") { const ahead = { x: target.x + DIRS[direction].x * 3, y: target.y + DIRS[direction].y * 3 }; selected = possible.reduce((best, candidate) => distance(step(ghost, candidate), ahead) < distance(step(ghost, best), ahead) ? candidate : best, possible[0]); }
    else if (ghost.name === "inky") { selected = possible[tick % 3 === 0 ? 0 : Math.min(1, possible.length - 1)]; }
    else if (distance(ghost, target) > 8) selected = possible.reduce((best, candidate) => distance(step(ghost, candidate), target) > distance(step(ghost, best), target) ? candidate : best, possible[0]);
    return { ...ghost, ...step(ghost, selected), direction: selected };
  };

  useEffect(() => {
    if (phase !== "playing") return;
    const timer = window.setInterval(() => {
      tickRef.current += 1; const tick = tickRef.current;
      setPacman((current) => { const turned = isOpen(step(current, nextDirection)) ? nextDirection : direction; setDirection(turned); return isOpen(step(current, turned)) ? step(current, turned) : current; });
      setGhosts((current) => current.map((ghost) => moveGhost(ghost, pacman, tick)));
      setPowerTicks((current) => Math.max(0, current - 1));
    }, Math.max(110, 190 / config.speed));
    return () => window.clearInterval(timer);
    // The loop intentionally closes over the current movement snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.speed, direction, nextDirection, pacman, phase]);

  useEffect(() => {
    if (phase !== "playing") return;
    const currentKey = key(pacman);
    if (pellets.has(currentKey)) {
      const isPower = MAZE[pacman.y][pacman.x] === "o"; const value = isPower ? 50 : 10;
      // Collection is a state transition driven by the game loop.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPellets((current) => { const next = new Set(current); next.delete(currentKey); return next; });
      setCombo((current) => current + 1); addPoints(value, pacman, isPower ? "POWER UP!" : `+${value}`); if (isPower) { setPowerTicks(config.power * 5); setMessage("HUNT MODE"); }
    }
    if (fruit && key(fruit) === currentKey) { setFruit(null); addPoints(250, pacman, "+250 FRUIT"); setMessage("FRUIT BONUS!"); }
    if (pelletCount <= 1) { setPhase("level"); setMessage("MAZE CLEARED"); addPoints(500, pacman, "+500 LEVEL"); }
    const hit = ghosts.find((ghost) => key(ghost) === currentKey);
    if (hit) {
      if (powerTicks > 0) { addPoints(200 * Math.max(1, combo), hit, `+${200 * Math.max(1, combo)}`); setGhosts((current) => current.map((ghost) => ghost.name === hit.name ? { ...ghost, ...GHOST_STARTS[ghost.name], frightened: false } : ghost)); }
      else { setLives((current) => current - 1); blip(120, 0.3); if (lives <= 1) { setPhase("gameover"); setMessage("GAME OVER"); } else { setMessage("WATCH OUT!"); resetRound(); } }
    }
  }, [addPoints, combo, config.power, fruit, ghosts, lives, pelletCount, pacman, pellets, phase, powerTicks, resetRound, blip]);

  useEffect(() => { if (phase !== "level") return; const timer = window.setTimeout(() => { setLevel((current) => current + 1); setPellets(createPellets()); setFruit({ x: 10, y: 14 }); resetRound(); setMessage("LEVEL UP!"); setPhase("playing"); }, 1800); return () => window.clearTimeout(timer); }, [phase, resetRound]);

  const setControl = (newDirection: Direction) => { setNextDirection(newDirection); if (phase === "ready") setPhase("playing"); };
  const entityStyle = (point: Point) => ({ left: `${(point.x / WIDTH) * 100}%`, top: `${(point.y / HEIGHT) * 100}%` });

  return (
    <main className="arcade-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">◉</span><div><p className="eyebrow">NEON ARCADE / 1980</p><h1>MAZE RUNNER</h1></div></div>
        <div className="top-actions"><div className="live-pill"><span className="live-dot" /> LIVE SCORE</div><button className="icon-button" aria-label={muted ? "Unmute sound" : "Mute sound"} onClick={() => setMuted((current) => !current)}>{muted ? "⌁" : "♫"}</button></div>
      </header>
      <section className="game-layout">
        <aside className="side-panel left-panel" aria-label="Game status">
          <div className="stat-block"><span className="stat-label">SCORE</span><strong>{score.toString().padStart(6, "0")}</strong><span className="score-rank">{score > highScore ? "NEW HIGH SCORE" : "KEEP CLIMBING"}</span></div>
          <div className="stat-block"><span className="stat-label">HIGH SCORE</span><strong className="cyan-text">{highScore.toString().padStart(6, "0")}</strong></div>
          <div className="panel-divider" />
          <div className="stat-block"><span className="stat-label">LEVEL</span><strong className="level-number">{level.toString().padStart(2, "0")}</strong><span className="level-bar"><i style={{ width: `${Math.max(8, (1 - pelletCount / 190) * 100)}%` }} /></span></div>
          <div className="stat-block"><span className="stat-label">LIVES</span><div className="lives">{Array.from({ length: config.lives }, (_, index) => <span key={`life-${index}`} className={`mini-pac ${index >= lives ? "lost" : ""}`} />)}</div></div>
        </aside>
        <section className="board-wrap" aria-label="Maze game board">
          <div className="board-frame"><div className="board-glow" /><div className="maze-board" style={{ gridTemplateColumns: `repeat(${WIDTH}, 1fr)` }}>
            {boardCells.map(({ x, y, cell }) => <div className={`maze-cell ${cell === "#" ? "wall" : "path"}`} key={`${x}-${y}`}>{cell === "." && pellets.has(key({ x, y })) && <span className="pellet" />}{cell === "o" && pellets.has(key({ x, y })) && <span className="power-pellet" />}</div>)}
            {fruit && <span className="fruit" style={entityStyle(fruit)} aria-label="Bonus fruit">◆</span>}
            <span className={`pacman ${direction} ${powerTicks > 0 ? "powered" : ""}`} style={entityStyle(pacman)} aria-label="Pac-Man" />
            {ghosts.map((ghost) => <span className={`ghost ghost-${ghost.name} ${ghost.frightened || powerTicks > 0 ? "frightened" : ""}`} style={entityStyle(ghost)} key={ghost.name} aria-label={`${GHOST_LABELS[ghost.name]} ghost`}><i /><i /></span>)}
            {particles.map((particle) => <span className="score-pop" style={entityStyle(particle)} key={particle.id}>{particle.text}</span>)}
            {phase !== "playing" && <div className="game-overlay"><div className="overlay-scan" /><p className="overlay-kicker">{phase === "paused" ? "SYSTEM PAUSED" : phase === "gameover" ? "RUN TERMINATED" : phase === "level" ? "SECTOR COMPLETE" : "INSERT COIN"}</p><h2>{message}</h2><p className="overlay-detail">{phase === "ready" ? "Arrow keys or WASD to navigate" : phase === "paused" ? "Press space to resume" : phase === "gameover" ? `Final score ${score.toLocaleString()}` : "Next maze loading..."}</p>{phase !== "level" && <button className="primary-button" onClick={start}>{phase === "gameover" ? "PLAY AGAIN" : phase === "paused" ? "RESUME RUN" : "START RUN"}<span>↗</span></button>}</div>}
          </div></div>
          <div className="board-caption"><span><b className="pulse-dot" /> QUARTER READY</span><span>PELLETS <b className="caption-number">{pelletCount}</b></span><span>COMBO <b className="caption-number">x{Math.max(1, combo)}</b></span></div>
        </section>
        <aside className="side-panel right-panel" aria-label="Game controls"><div className="mode-select"><span className="stat-label">DIFFICULTY MODE</span><div className="mode-buttons">{(Object.keys(DIFFICULTY) as Difficulty[]).map((mode) => <button className={difficulty === mode ? "selected" : ""} key={mode} onClick={() => { setDifficulty(mode); restart(); }}>{DIFFICULTY[mode].label}</button>)}</div></div><div className="ghost-guide"><span className="stat-label">THREAT LEVEL</span>{(Object.keys(GHOST_COLORS) as GhostName[]).map((name) => <div className="ghost-row" key={name}><span className={`ghost-icon ${GHOST_COLORS[name]}`} /> <span>{GHOST_LABELS[name]}</span><small>{name === "blinky" ? "HUNTER" : name === "pinky" ? "AMBUSH" : name === "inky" ? "TRICKSTER" : "RANDOM"}</small></div>)}</div><div className="control-hint"><span className="stat-label">CONTROLS</span><p><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or <kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd></p><button className="restart-button" onClick={restart}>↻ RESTART MAZE</button></div></aside>
      </section>
      <nav className="mobile-controls" aria-label="Touch movement controls"><button onClick={() => setControl("up")} aria-label="Move up">↑</button><div><button onClick={() => setControl("left")} aria-label="Move left">←</button><button onClick={() => setControl("down")} aria-label="Move down">↓</button><button onClick={() => setControl("right")} aria-label="Move right">→</button></div></nav>
      <footer className="footer"><span>© 1980 NEON ARCADE SYSTEMS</span><span>BUILD 1.9.84 <i className="footer-light" /></span></footer>
    </main>
  );
}
