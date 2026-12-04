const COLORS = ['#14b8a6', '#f59e0b', '#ec4899', '#6366f1', '#22c55e', '#f43f5e', '#0ea5e9'];

/** Números fixos (sem aleatório) para a animação ser sempre igual e não mudar a cada renderização. */
const CONFETTI = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 7) % 12) / 10,
  duration: 2.4 + ((i * 13) % 10) / 10,
  color: COLORS[i % COLORS.length],
  round: i % 3 === 0,
}));
const BALLOONS = [
  { left: 6, delay: 0, color: '#f43f5e' },
  { left: 22, delay: 0.6, color: '#14b8a6' },
  { left: 72, delay: 0.3, color: '#f59e0b' },
  { left: 88, delay: 0.9, color: '#6366f1' },
];

/** Confete caindo e balões subindo, por trás do conteúdo da janela. Some com "reduzir movimento". */
export function Celebration() {
  return (
    <div className="celebration pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {CONFETTI.map((c, i) => (
        <span
          key={i}
          className={c.round ? 'absolute top-0 size-2 rounded-full' : 'absolute top-0 h-3 w-1.5 rounded-sm'}
          style={{
            left: `${c.left}%`,
            backgroundColor: c.color,
            opacity: 0,
            animation: `confetti-fall ${c.duration}s ease-in ${c.delay}s 2 both`,
          }}
        />
      ))}
      {BALLOONS.map((b, i) => (
        <svg
          key={i}
          viewBox="0 0 40 70"
          className="absolute -bottom-20 h-20 w-12"
          style={{ left: `${b.left}%`, animation: `balloon-rise 6s ease-in ${b.delay}s both` }}
        >
          <ellipse cx="20" cy="20" rx="16" ry="19" fill={b.color} />
          <ellipse cx="14" cy="13" rx="4" ry="6" fill="white" opacity="0.35" />
          <path d="M17 39 L23 39 L20 44 Z" fill={b.color} />
          <path d="M20 44 C 14 52, 26 58, 20 70" stroke="#94a3b8" strokeWidth="1" fill="none" />
        </svg>
      ))}
    </div>
  );
}
