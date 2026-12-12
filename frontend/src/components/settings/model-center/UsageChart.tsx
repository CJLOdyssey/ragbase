import { useMemo, useState, type MouseEvent } from 'react';
import { Icon } from './Icon';
import { dayLabel, formatCount, shortDate } from './meta';

export interface ChartPoint {
  date: string;
  value: number;
}

function niceTop(peak: number): number {
  const value = Math.max(1, peak);
  const base = 10 ** Math.floor(Math.log10(value));
  const factor = value / base;
  const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  return (steps.find((step) => factor <= step) ?? 10) * base;
}

function smoothPath(
  points: Array<{ x: number; y: number }>,
  height: number,
): string {
  if (!points.length) return '';
  if (points.length === 1) {
    return `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  if (points.length < 3) {
    return points
      .map(
        (point, index) =>
          `${index ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`,
      )
      .join(' ');
  }
  let path = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] || points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] || p2;
    const k = 0.82;
    const c1x = p1.x + ((p2.x - p0.x) / 6) * k;
    const c2x = p2.x - ((p3.x - p1.x) / 6) * k;
    const c1y = Math.max(0, Math.min(height, p1.y + ((p2.y - p0.y) / 6) * k));
    const c2y = Math.max(0, Math.min(height, p2.y - ((p3.y - p1.y) / 6) * k));
    path += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return path;
}

export default function UsageChart({
  points,
  singleDay,
  total,
  loading,
  error,
}: {
  points: ChartPoint[];
  singleDay: boolean;
  total: number;
  loading: boolean;
  error: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = 160;
  const P = 6;
  const peak = Math.max(1, ...points.map((point) => point.value));
  const top = niceTop(peak * 1.2);

  const chart = useMemo(() => {
    const px = (index: number) =>
      points.length === 1 ? 0 : (index / (points.length - 1)) * W;
    const py = (value: number) => H - P - (value / top) * (H - P * 2);
    const vertices = points.map((point, index) => ({
      x: px(index),
      y: py(point.value),
    }));
    const line = smoothPath(vertices, H);
    const area =
      singleDay && points.length === 2
        ? `M${vertices[0].x} ${vertices[0].y} L${vertices[1].x} ${vertices[1].y} L${W} ${H} L0 ${H} Z`
        : `${line} L${W} ${H} L0 ${H} Z`;
    return { area, px };
  }, [points, singleDay, top]);

  const axis = useMemo(() => {
    if (singleDay && points.length === 2) {
      return [dayLabel(points[0].date), dayLabel(points[1].date)];
    }
    if (points.length === 1) return [dayLabel(points[0].date)];
    const count = Math.min(4, points.length);
    if (count === points.length) return points.map((point) => shortDate(point.date));
    return Array.from({ length: count }, (_, index) => {
      const pointIndex = Math.round(
        ((points.length - 1) * index) / Math.max(1, count - 1),
      );
      return shortDate(points[pointIndex].date);
    });
  }, [points, singleDay]);

  const handleMove = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !points.length) return;
    const ratio = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / rect.width),
    );
    if (singleDay) {
      setHover(0);
      return;
    }
    setHover(
      Math.max(
        0,
        Math.min(points.length - 1, Math.round(ratio * (points.length - 1))),
      ),
    );
  };

  if (loading) {
    return (
      <div className="v7-ua-empty">
        <Icon name="i-loader" className="i-14 animate-spin" />
        <span>正在读取调用量…</span>
      </div>
    );
  }
  if (error) {
    return <div className="v7-ua-empty">调用量读取失败，请稍后重试</div>;
  }
  if (!total || !points.some((point) => point.value > 0)) {
    return (
      <div className="v7-ua-empty">
        <span>未产生调用量</span>
      </div>
    );
  }

  const active =
    hover === null
      ? null
      : points[Math.max(0, Math.min(points.length - 1, hover))];
  const activeLeft =
    hover === null
      ? 0
      : points.length <= 1
        ? 50
        : (chart.px(Math.min(hover, points.length - 1)) / W) * 100;

  return (
    <div className="v7-ua-chart">
      <div className="v7-ua-plotwrap">
        <div className="v7-ua-yaxis" aria-hidden="true">
          <span>{formatCount(top)}</span>
          <span>{formatCount(Math.round(top / 2))}</span>
          <span>0</span>
        </div>
        <div
          className="v7-ua-plot"
          onMouseMove={handleMove}
          onMouseLeave={() => setHover(null)}
          role="img"
          aria-label={`调用次数 ${formatCount(total)}`}
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {[0, 0.5, 1].map((tick) => {
              const y = H - P - tick * (H - P * 2);
              return (
                <line
                  key={tick}
                  x1="0"
                  y1={y}
                  x2={W}
                  y2={y}
                  stroke="var(--color-border-subtle)"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
            <path d={chart.area} fill="var(--color-accent)" fillOpacity="0.72" />
          </svg>
          {active && (
            <>
              <div
                className="v7-ua-cursor"
                style={{ left: `${activeLeft}%` }}
              />
              <div
                className="v7-ua-tip"
                style={{
                  left: `${Math.max(12, Math.min(88, activeLeft))}%`,
                  top: '50%',
                }}
              >
                <div className="v7-ua-tip-d">{active.date}</div>
                <div className="v7-ua-tip-r">
                  <span>调用次数</span>
                  <b>{formatCount(active.value)}</b>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="v7-ua-x">
        {axis.map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>
    </div>
  );
}
