import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getKeyUsageDaily,
  type KeyItem,
  type KeyUsageDay,
} from '@/data/keys';
import { Icon } from './Icon';
import {
  addDays,
  dayCount,
  formatCount,
  keyMaskLabel,
  shortDate,
  todayISO,
} from './meta';
import UsageChart, { type ChartPoint } from './UsageChart';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

import {
  PRESETS,
  UsageDatePopover,
  monthStart,
  presetRange,
  shiftMonth,
  type Preset,
} from './usage_calendar';

export default function UsagePane({
  keys,
  models,
}: {
  keys: KeyItem[];
  models: string[];
}) {
  const [preset, setPreset] = useState<Preset>('30');
  const [range, setRange] = useState(() => presetRange('30'));
  const [customFrom, setCustomFrom] = useState(range.from);
  const [customTo, setCustomTo] = useState(range.to);
  const [customEditing, setCustomEditing] = useState(false);
  const [calMonth, setCalMonth] = useState(() =>
    shiftMonth(monthStart(range.to), -1),
  );
  const [dateOpen, setDateOpen] = useState(false);
  const [keyFilter, setKeyFilter] = useState('all');
  const [modelFilter, setModelFilter] = useState('all');
  const [keyOpen, setKeyOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [keyQuery, setKeyQuery] = useState('');
  const [modelQuery, setModelQuery] = useState('');
  const [data, setData] = useState<{
    total_requests: number;
    days: KeyUsageDay[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const dateRef = useRef<HTMLDivElement>(null);
  const keyRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!dateRef.current?.contains(event.target as Node)) setDateOpen(false);
      if (!keyRef.current?.contains(event.target as Node)) setKeyOpen(false);
      if (!modelRef.current?.contains(event.target as Node))
        setModelOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDateOpen(false);
        setKeyOpen(false);
        setModelOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const single = dayCount(range.from, range.to) === 1;
    const next = addDays(range.from, 1);
    const queryTo = single && next <= todayISO() ? next : range.to;
    setLoading(true);
    setError(false);
    const timer = window.setTimeout(() => {
      void getKeyUsageDaily({
        from: range.from,
        to: queryTo,
        keyId: keyFilter === 'all' ? undefined : keyFilter,
        model: modelFilter === 'all' ? undefined : modelFilter,
      })
        .then((result) => {
          if (!cancelled) {
            setData({
              total_requests: result.total_requests,
              days: result.days,
            });
          }
        })
        .catch(() => {
          if (!cancelled) setError(true);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [keyFilter, modelFilter, range.from, range.to]);

  const dailyMap = useMemo(
    () => new Map((data?.days ?? []).map((day) => [day.date, day.requests])),
    [data],
  );

  const singleDay = dayCount(range.from, range.to) === 1;
  const chartPoints = useMemo<ChartPoint[]>(() => {
    if (singleDay) {
      const next = addDays(range.from, 1);
      return [
        { date: range.from, value: dailyMap.get(range.from) ?? 0 },
        { date: next, value: dailyMap.get(next) ?? 0 },
      ];
    }
    return Array.from(
      { length: dayCount(range.from, range.to) },
      (_, index) => {
        const date = addDays(range.from, index);
        return { date, value: dailyMap.get(date) ?? 0 };
      },
    );
  }, [dailyMap, range.from, range.to, singleDay]);

  const total = singleDay
    ? (dailyMap.get(range.from) ?? 0)
    : (data?.total_requests ?? 0);

  const keyOptions = useMemo(
    () =>
      keys.filter((key) => {
        const query = keyQuery.trim().toLowerCase();
        if (!query) return true;
        return `${key.label || ''} ${key.key_masked || ''}`
          .toLowerCase()
          .includes(query);
      }),
    [keyQuery, keys],
  );

  const modelOptions = useMemo(() => {
    const unique = Array.from(new Set(models)).sort((a, b) =>
      a.localeCompare(b),
    );
    const query = modelQuery.trim().toLowerCase();
    return unique.filter(
      (model) => !query || model.toLowerCase().includes(query),
    );
  }, [modelQuery, models]);

  const selectedKey = keys.find((key) => key.id === keyFilter);
  const keyText = selectedKey
    ? selectedKey.label || keyMaskLabel(selectedKey.key_masked)
    : '全部';
  const modelText = modelFilter === 'all' ? '全部' : modelFilter;

  const rangeText =
    preset === 'custom'
      ? range.from === range.to
        ? shortDate(range.from)
        : `${shortDate(range.from)} - ${shortDate(range.to)}`
      : PRESETS.find((item) => item.value === preset)?.label || '近 30 天';

  const applyPreset = (value: Preset) => {
    const next = presetRange(value);
    setPreset(value);
    setRange(next);
    setCustomFrom(next.from);
    setCustomTo(next.to);
    setCustomEditing(false);
    setDateOpen(false);
  };

  const applyCustom = () => {
    if (!customFrom || !customTo || customFrom > customTo) return;
    setPreset('custom');
    setRange({ from: customFrom, to: customTo });
    setCustomEditing(false);
    setDateOpen(false);
  };

  const openCustom = () => {
    setCustomEditing(true);
    setCalMonth(shiftMonth(monthStart(customTo || range.to), -1));
  };

  const handleDayClick = (value: string) => {
    setCustomEditing(true);
    // 已有完整区间时，下一次点击视为新区间的起点
    if (!customFrom || customTo) {
      setCustomFrom(value);
      setCustomTo('');
      return;
    }
    if (value < customFrom) {
      setCustomFrom(value);
      setCustomTo(customFrom);
      return;
    }
    setCustomTo(value);
  };

  return (
    <section className="v6-view v7-ua-pane" id="paneUsage" data-pane="usage">
      <div className="v7-ua-top">
        <div className="v7-ua-filterbar">
          <div className="v7-ua-datewrap" ref={dateRef}>
            <UiButton
              type="button"
              className="v7-ua-pill"
              aria-haspopup="dialog"
              aria-expanded={dateOpen}
              onClick={() => {
                if (!dateOpen) {
                  setCustomEditing(false);
                  setCalMonth(shiftMonth(monthStart(customTo || range.to), -1));
                }
                setDateOpen((current) => !current);
              }}
            >
              <span className="v7-ua-pk">时间维度</span>
              <span className="v7-ua-pdiv" />
              <span className="v7-ua-pv">{rangeText}</span>
              <Icon name="i-chev-down" className="i-12 v7-filter-ico" />
            </UiButton>
            {dateOpen && (
              <UsageDatePopover
                preset={preset}
                onPreset={applyPreset}
                customEditing={customEditing}
                onCustom={openCustom}
                calMonth={calMonth}
                onMonth={setCalMonth}
                customFrom={customFrom}
                customTo={customTo}
                onDay={handleDayClick}
                onApply={applyCustom}
              />
            )}
          </div>

          <div className="v7-ua-pillwrap" ref={keyRef}>
            <UiButton
              type="button"
              className="v7-ua-pill"
              aria-haspopup="listbox"
              aria-expanded={keyOpen}
              onClick={() => {
                setKeyOpen((current) => !current);
                setKeyQuery('');
              }}
            >
              <span className="v7-ua-pk">API Key</span>
              <span className="v7-ua-pdiv" />
              <span className="v7-ua-pv">{keyText}</span>
              <Icon name="i-chev-down" className="i-12 v7-filter-ico" />
            </UiButton>
            {keyOpen && (
              <div className="v7-ua-menu" role="listbox">
                <div className="v7-ua-fsearch">
                  <Icon name="i-search" />
                  <UiInput
                    type="text"
                    autoComplete="off"
                    placeholder="搜索 API Key..."
                    value={keyQuery}
                    onChange={(event) => setKeyQuery(event.target.value)}
                  />
                </div>
                <div className="v7-ua-flist">
                  <UiButton
                    type="button"
                    className={`v7-ua-frow ${keyFilter === 'all' ? 'is-on' : ''}`}
                    role="option"
                    aria-selected={keyFilter === 'all'}
                    onClick={() => {
                      setKeyFilter('all');
                      setKeyOpen(false);
                    }}
                  >
                    <span className="v7-ua-fnm">全部</span>
                    {keyFilter === 'all' && (
                      <Icon name="i-check" className="i-14 v7-ua-fck" />
                    )}
                  </UiButton>
                  {keyOptions.map((key) => {
                    const active = key.id === keyFilter;
                    return (
                      <UiButton
                        key={key.id}
                        type="button"
                        className={`v7-ua-frow ${active ? 'is-on' : ''}`}
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setKeyFilter(key.id);
                          setKeyOpen(false);
                        }}
                      >
                        <span className="v7-ua-fnm">
                          {key.label || keyMaskLabel(key.key_masked)}
                        </span>
                        <span className="v7-ua-fsub">
                          {keyMaskLabel(key.key_masked)}
                        </span>
                        {active && (
                          <Icon name="i-check" className="i-14 v7-ua-fck" />
                        )}
                      </UiButton>
                    );
                  })}
                  {!keyOptions.length && (
                    <div className="v7-ua-fempty">没有匹配项</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="v7-ua-pillwrap" ref={modelRef}>
            <UiButton
              type="button"
              className="v7-ua-pill"
              aria-haspopup="listbox"
              aria-expanded={modelOpen}
              onClick={() => {
                setModelOpen((current) => !current);
                setModelQuery('');
              }}
            >
              <span className="v7-ua-pk">模型</span>
              <span className="v7-ua-pdiv" />
              <span className="v7-ua-pv">{modelText}</span>
              <Icon name="i-chev-down" className="i-12 v7-filter-ico" />
            </UiButton>
            {modelOpen && (
              <div
                className="v7-ua-menu"
                role="listbox"
                style={{ left: 'auto', right: 0 }}
              >
                <div className="v7-ua-fsearch">
                  <Icon name="i-search" />
                  <UiInput
                    type="text"
                    autoComplete="off"
                    placeholder="搜索模型..."
                    value={modelQuery}
                    onChange={(event) => setModelQuery(event.target.value)}
                  />
                </div>
                <div className="v7-ua-flist">
                  <UiButton
                    type="button"
                    className={`v7-ua-frow ${modelFilter === 'all' ? 'is-on' : ''}`}
                    role="option"
                    aria-selected={modelFilter === 'all'}
                    onClick={() => {
                      setModelFilter('all');
                      setModelOpen(false);
                    }}
                  >
                    <span className="v7-ua-fnm">全部</span>
                    {modelFilter === 'all' && (
                      <Icon name="i-check" className="i-14 v7-ua-fck" />
                    )}
                  </UiButton>
                  {modelOptions.map((model) => {
                    const active = model === modelFilter;
                    return (
                      <UiButton
                        key={model}
                        type="button"
                        className={`v7-ua-frow ${active ? 'is-on' : ''}`}
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setModelFilter(model);
                          setModelOpen(false);
                        }}
                      >
                        <span className="v7-ua-fnm">{model}</span>
                        {active && (
                          <Icon name="i-check" className="i-14 v7-ua-fck" />
                        )}
                      </UiButton>
                    );
                  })}
                  {!modelOptions.length && (
                    <div className="v7-ua-fempty">没有匹配项</div>
                  )}
                </div>
              </div>
            )}
          </div>

          <UiButton
            type="button"
            className="v7-ua-clear"
            onClick={() => {
              setKeyFilter('all');
              setModelFilter('all');
            }}
          >
            清除筛选条件
          </UiButton>
        </div>
      </div>

      <div className="v7-ua-sec">
        <div className="v7-ua-card is-col">
          <div className="v7-ua-chead">
            <span className="v7-ua-chead-k">调用次数</span>
            <span className="v7-ua-chead-v">{formatCount(total)}</span>
          </div>
          <UsageChart
            points={chartPoints}
            singleDay={singleDay}
            total={total}
            loading={loading}
            error={error}
          />
        </div>
      </div>
    </section>
  );
}
