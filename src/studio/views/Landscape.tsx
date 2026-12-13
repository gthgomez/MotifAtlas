/** A small vector record sleeve, with a different light for each game cue. */
export function Landscape({ scene }: { scene: string }) {
  const twilight = ['battle', 'boss', 'dungeon', 'defeat'].includes(scene);
  const sea = ['menu', 'story'].includes(scene);
  const colors = twilight
    ? ['#554686', '#f49885', '#fff2c1', '#ad6062', '#673f64', '#342e51', '#211c38']
    : sea
      ? ['#493c96', '#70d3eb', '#faf6ce', '#7eabc7', '#497dab', '#364d80', '#242743']
      : ['#86d8c2', '#ffe9a2', '#fffad5', '#83ba97', '#398d80', '#165e60', '#073b47'];
  return (
    <svg className="sleeve" aria-hidden="true" viewBox="0 0 192 144" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor={colors[0]} />
          <stop offset=".82" stopColor={colors[1]} />
        </linearGradient>
        <path id="pine" d="M0 0L-3 9H-1L-5 17H-2L-7 25H-1V30H1V25H7L2 17H5L1 9H3Z" />
      </defs>
      <rect width="192" height="144" fill="url(#sky)" />
      <circle cx="123" cy="50" r="28" fill={colors[2]} />
      <path
        fill="#fff"
        opacity=".58"
        d="M0 40l13-3 4-3 9-1 4-4 8-1 6 4 13 2 4 3 23 3zM135 26l13-3 6-4 7-2 9 3 7 3 15 1v2z"
      />
      <path fill={colors[3]} d="M0 82L24 48 33 57 50 33 61 45 78 69 90 54 115 80 164 33 192 63V144H0Z" />
      <path fill={colors[1]} d="M50 33l-13 19 10-7 4 5 1-8 9 4zM164 33l-21 20 16-10 4 4 3-7 10 7z" />
      <path fill={colors[4]} d="M0 53L22 71 57 58 86 81 117 85 152 61 167 65 192 41V144H0Z" />
      <path fill={colors[1]} d="M42 84h123l-13 14-77 9-29-7z" />
      <path
        fill={colors[5]}
        d="M0 60L30 70 59 83 97 90 62 91 50 98 90 103 157 96 130 92 112 91 137 85 164 71 192 68V144H0Z"
      />
      <g fill={colors[5]}>
        <path d="M49 80V58H47L54 46 61 58H59V81M60 80V65H72V80M69 77V62H67L73 52 79 62H77V83" />
        <path d="M54 52V36L67 40 55 43V51" />
      </g>
      <path fill={colors[1]} d="M53 62h2v5h-2zM72 66h2v4h-2z" />
      {Array.from({ length: 32 }, (_, i) => (
        <use
          key={i}
          href="#pine"
          fill={colors[6]}
          transform={
            'translate(' +
            (i % 2 ? 192 - i * 2 : i * 2) +
            ' ' +
            (56 + i * 1.9 + Math.sin(i * 5) * 8) +
            ') scale(' +
            (1.7 - i * 0.032) +
            ')'
          }
        />
      ))}
      <path fill={colors[6]} d="M0 79L47 106 85 122 130 114 192 87V144H0Z" />
      <path fill={colors[3]} d="M107 99c-13 6-37 6-21 12s50 14-6 33H43c96-27 2-24 29-38 7-4 19-3 35-7" />
      <path
        stroke={colors[6]}
        fill="none"
        strokeWidth="1.4"
        d="M81 26q5-1 8 3 2-5 6-5m-22-5q4 0 5 3 1-3 5-4m21 20q3 0 4 2 2-3 5-3"
      />
    </svg>
  );
}
