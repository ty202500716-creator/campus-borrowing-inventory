/** Small dependency-free SVG charts. All values come from the API. */

export function GroupedBars({ data, series, height = 220 }) {
  const w = 560; const padL = 34; const padB = 28; const padT = 10;
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] || 0)));
  const nice = Math.max(4, Math.ceil(max / 4) * 4);
  const iw = w - padL - 8; const ih = height - padB - padT;
  const gw = iw / Math.max(1, data.length);
  const bw = Math.min(26, (gw - 12) / series.length);
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${height}`} width="100%" role="img" aria-label={series.map((s) => s.label).join(' and ')}>
        {[0, 1, 2, 3, 4].map((i) => {
          const y = padT + ih - (ih * i) / 4;
          return (<g key={i}><line x1={padL} x2={w - 8} y1={y} y2={y} stroke="var(--border)" /><text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="var(--text-2)">{Math.round((nice * i) / 4)}</text></g>);
        })}
        {data.map((d, i) => {
          const cx = padL + gw * i + gw / 2;
          return (
            <g key={d.label}>
              {series.map((s, j) => {
                const v = d[s.key] || 0; const h = (ih * v) / nice;
                const x = cx - (bw * series.length) / 2 + j * bw;
                return <rect key={s.key} x={x} y={padT + ih - h} width={bw - 3} height={h} rx="3" fill={s.color}><title>{`${d.label}: ${v} ${s.label.toLowerCase()}`}</title></rect>;
              })}
              <text x={cx} y={height - 8} textAnchor="middle" fontSize="10" fill="var(--text-2)">{d.label.split(' ')[0]}</text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">{series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>
    </div>
  );
}

export function Donut({ data, size = 160 }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const r = 56; const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="row" style={{ gap: 24, alignItems: 'center' }}>
      <svg viewBox="0 0 160 160" width={size} height={size} role="img" aria-label="Requests by status">
        <circle cx="80" cy="80" r={r} fill="none" stroke="var(--border)" strokeWidth="22" />
        {total > 0 && data.map((d) => {
          const len = (d.value / total) * c;
          const el = <circle key={d.label} cx="80" cy="80" r={r} fill="none" stroke={d.color} strokeWidth="22" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 80 80)"><title>{`${d.label}: ${d.value}`}</title></circle>;
          offset += len; return el;
        })}
        <text x="80" y="78" textAnchor="middle" fontSize="24" fontWeight="700" fill="var(--text)">{total}</text>
        <text x="80" y="96" textAnchor="middle" fontSize="10" fill="var(--text-2)">requests</text>
      </svg>
      <div className="stack-sm small">
        {data.map((d) => <div key={d.label} className="row" style={{ gap: 8 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: d.color, display: 'inline-block' }} /><span>{d.label}</span><strong>{d.value}</strong></div>)}
      </div>
    </div>
  );
}

/** Horizontal bars: total (light) with available (solid) overlay. */
export function StockBars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.total));
  return (
    <div>
      {data.map((d) => (
        <div className="hbar" key={d.name}>
          <span className="truncate" title={d.name}>{d.name}</span>
          <div className="track" title={`${d.available} available of ${d.total}`}>
            <span className="total" style={{ width: `${(d.total / max) * 100}%` }} />
            <span style={{ width: `${(d.available / max) * 100}%` }} />
          </div>
          <span className="small right">{d.available}/{d.total}</span>
        </div>
      ))}
      <div className="chart-legend" style={{ marginTop: 8 }}><span><i style={{ background: 'var(--success)' }} />Available</span><span><i style={{ background: 'var(--text-2)' }} />Total</span></div>
    </div>
  );
}
