const faces = {
  source: ["##     ##", "#       #", "#  # #  #", "#       #", "#   #   #", "##     ##"],
  first:  ["##     ##", "#       #", "#  # #  #", "#       #", "#  ###  #", "##     ##"],
  second: ["##     ##", "#       #", "#  # #  #", "#   #   #", "#   #   #", "##     ##"],
};

function Echo({x, y, scale, variant}: {
  x: number; y: number; scale: number; variant: keyof typeof faces;
}) {
  const glyph = faces[variant];
  const dots = [];
  // Etch a dot screen directly onto a faceted capsule. The extra column on
  // the right turns away from the viewer and catches less light.
  for (let row = 0; row < 13; row++) {
    for (let col = 0; col < 18; col++) {
      const edge = Math.min(col, 17 - col, row, 12 - row);
      const corner = Math.min(row + col, row + 17 - col, 12 - row + col, 29 - row - col);
      if (corner < 3) continue;
      const right = col > 13;
      const px = col * 5.45 - (right ? (col - 13) * 1.65 : 0) - 43;
      const py = row * 5.45 + col * 0.75 - (right ? (col - 13) * 3 : 0) - 38;
      const lit = row >= 3 && row <= 8 && col >= 3 && col <= 11 && glyph[row - 3][col - 3] === "#";
      const light = lit ? 1 : edge === 0 ? .62 : right ? .20 + (12-row)*.012 : .16 + (13-col)*.014 + (12-row)*.016;
      dots.push(<circle key={row * 18 + col} cx={px} cy={py} r={lit ? 2.2 : edge === 0 ? 1.65 : 1.38} opacity={light} fill={lit ? (variant === "source" ? "#f8d49b" : "#faf1df") : "currentColor"} />);
    }
  }
  return <g transform={`translate(${x} ${y}) scale(${scale})`} color={variant === "source" ? "#f1ad60" : "#dec6a1"}>{dots}</g>;
}

export default function BranchArt() {
  return (
    <svg className="branch-art" viewBox="0 0 540 286" aria-hidden="true" fill="none">
      <defs>
        <pattern id="fork-grid" width="13" height="13" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".7" fill="#d0b287" opacity=".16" />
        </pattern>
      </defs>
      <rect x="8" y="10" width="518" height="264" fill="url(#fork-grid)" />
      <g stroke="#68543a" strokeWidth=".8">
        <path d="M20 32v-9h9m479 0h9v9M20 253v9h9m479 0h9v-9" />
        <path d="M51 160h36m-18-15v30m393-98h22m-11-11v22m-11 126h22m-11-11v22" strokeDasharray="1 4" />
      </g>
      <g stroke="#dbaa66" strokeWidth="1.2" strokeLinecap="round" strokeDasharray="1 4.5">
        <path d="M194 151h57q10 0 18-8l54-54q8-8 21-8h44" />
        <path d="M248 151h5q10 0 18 8l46 46q8 8 21 8h50" />
      </g>
      <g className="branch-pulses" stroke="#f3d9ab" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="2 210">
        <path d="M194 151h57q10 0 18-8l54-54q8-8 21-8h44" />
        <path d="M194 151h59q10 0 18 8l46 46q8 8 21 8h50" />
      </g>
      <circle cx="252" cy="151" r="4" fill="#191714" stroke="#eab875" />
      <circle cx="252" cy="151" r="1.4" fill="#eab875" />
      <Echo x={143} y={149} scale={1.65} variant="source" />
      <Echo x={427} y={80} scale={.95} variant="first" />
      <Echo x={427} y={211} scale={.95} variant="second" />
      <g fill="#b6a58e" fontFamily="ui-monospace, monospace" fontSize="10" letterSpacing="1.8">
        <text x="140" y="233" textAnchor="middle">SOURCE</text>
        <text x="425" y="139" textAnchor="middle">FORK A</text>
        <text x="425" y="268" textAnchor="middle">FORK B</text>
      </g>
    </svg>
  );
}
