import { addDays, parseISO, toISO, todayISO } from './meta';
import { Icon } from './Icon';
import UiButton from '@/ui/button';

export type Preset =
  | 'today'
  | 'yesterday'
  | '7'
  | '30'
  | 'month'
  | 'lastmonth'
  | 'custom';

export const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: 'today', label: '今天' },
  { value: 'yesterday', label: '昨天' },
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
  { value: 'month', label: '本月' },
  { value: 'lastmonth', label: '上月' },
];

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function monthStart(value: string): Date {
  const date = parseISO(value);
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function shiftMonth(date: Date, offset: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

function monthTitle(date: Date): string {
  return `${date.getFullYear()}年${date.getMonth() + 1}月`;
}

function monthCells(date: Date): Array<{ date: string; day: number } | null> {
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((firstWeekday + totalDays) / 7) * 7;
  return Array.from({ length: cellCount }, (_, index) => {
    const day = index - firstWeekday + 1;
    if (day < 1 || day > totalDays) return null;
    return { date: toISO(new Date(year, month, day)), day };
  });
}

function fullDateLabel(value: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

export function presetRange(preset: Preset): { from: string; to: string } {
  const today = parseISO(todayISO());
  const from = new Date(today);
  const to = new Date(today);
  if (preset === 'yesterday') {
    from.setDate(from.getDate() - 1);
    to.setDate(to.getDate() - 1);
  } else if (preset === '7') {
    from.setDate(from.getDate() - 6);
  } else if (preset === '30') {
    from.setDate(from.getDate() - 29);
  } else if (preset === 'month') {
    from.setDate(1);
  } else if (preset === 'lastmonth') {
    from.setMonth(from.getMonth() - 1, 1);
    to.setDate(0);
  }
  return { from: toISO(from), to: toISO(to) };
}

interface UsageDatePopoverProps {
  preset: Preset;
  onPreset: (value: Preset) => void;
  customEditing: boolean;
  onCustom: () => void;
  calMonth: Date;
  onMonth: (date: Date) => void;
  customFrom: string;
  customTo: string;
  onDay: (value: string) => void;
  onApply: () => void;
}

export function UsageDatePopover({
  preset,
  onPreset,
  customEditing,
  onCustom,
  calMonth,
  onMonth,
  customFrom,
  customTo,
  onDay,
  onApply,
}: UsageDatePopoverProps) {
  const today = todayISO();
  const visibleMonths = [calMonth, shiftMonth(calMonth, 1)];
  const currentMonth = monthStart(today);
  const canGoNext = shiftMonth(calMonth, 1).getTime() < currentMonth.getTime();

  return (
    <div className="v7-ua-datepop is-menu" role="dialog" aria-label="选择时间范围">
      <div className="v7-ua-dquick">
        {PRESETS.map((item) => (
          <UiButton
            key={item.value}
            type="button"
            className={`v7-ua-dqbtn ${preset === item.value ? 'is-on' : ''}`}
            aria-pressed={preset === item.value}
            onClick={() => onPreset(item.value)}
          >
            <span>{item.label}</span>
            {preset === item.value && (
              <Icon name="i-check" className="i-12 v7-ua-dck" />
            )}
          </UiButton>
        ))}
        <UiButton
          type="button"
          className={`v7-ua-dqbtn v7-ua-dqbtn-custom ${customEditing ? 'is-on' : ''}`}
          aria-pressed={customEditing}
          onClick={onCustom}
        >
          <span>自定义</span>
          {preset === 'custom' && (
            <Icon name="i-check" className="i-12 v7-ua-dck" />
          )}
        </UiButton>
      </div>

      <div className="v7-ua-dcals">
        <div className="v7-ua-calwrap">
          <UiButton
            type="button"
            className="v7-ua-calnav"
            aria-label="上个月"
            onClick={() => onMonth(shiftMonth(calMonth, -1))}
          >
            <Icon name="i-arrow-left" className="i-12" />
          </UiButton>

          <div className="v7-ua-months">
            {visibleMonths.map((month) => (
              <div className="v7-ua-month" key={monthTitle(month)}>
                <div className="v7-ua-mtitle">{monthTitle(month)}</div>
                <div className="v7-ua-week" aria-hidden="true">
                  {WEEKDAYS.map((weekday) => (
                    <span key={weekday}>{weekday}</span>
                  ))}
                </div>
                <div className="v7-ua-grid">
                  {monthCells(month).map((cell, index) => {
                    if (!cell) {
                      return (
                        <span
                          className="v7-ua-day is-blank"
                          key={`blank-${monthTitle(month)}-${index}`}
                        />
                      );
                    }
                    const selected =
                      cell.date === customFrom || cell.date === customTo;
                    const inRange = Boolean(
                      customFrom &&
                        customTo &&
                        cell.date > customFrom &&
                        cell.date < customTo,
                    );
                    const classes = ['v7-ua-day'];
                    if (selected) classes.push('is-sel');
                    if (inRange) {
                      classes.push('is-in');
                      if (cell.date === addDays(customFrom, 1)) {
                        classes.push('row-s');
                      }
                      if (cell.date === addDays(customTo, -1)) {
                        classes.push('row-e');
                      }
                    }
                    return (
                      <UiButton
                        type="button"
                        className={classes.join(' ')}
                        key={cell.date}
                        disabled={cell.date > today}
                        aria-label={fullDateLabel(cell.date)}
                        aria-pressed={selected}
                        onClick={() => onDay(cell.date)}
                      >
                        {cell.day}
                      </UiButton>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <UiButton
            type="button"
            className="v7-ua-calnav is-right"
            aria-label="下个月"
            disabled={!canGoNext}
            onClick={() => onMonth(shiftMonth(calMonth, 1))}
          >
            <Icon name="i-arrow-left" className="i-12" />
          </UiButton>
        </div>

        <div className="v7-ua-datefoot">
          <UiButton
            type="button"
            className="v6-btn v6-btn-primary v7-ua-dateapply"
            disabled={!customFrom || !customTo || customFrom > customTo}
            onClick={onApply}
          >
            应用
          </UiButton>
        </div>
      </div>
    </div>
  );
}
