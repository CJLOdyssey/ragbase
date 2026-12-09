import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Check, ChevronDown, Search } from '@/components/icons/modules';
import { ProviderIcon as BrandMark } from '@/components/icons/model/ProviderIcon';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';
import '../../styles/filter-menu.css';

export interface FilterOption {
  value: string;
  label: string;
  group?: string;
  brandProvider?: string;
}

export interface FilterMenuProps {
  /** 筛选项名称，例如“模型类型”。 */
  label: string;
  /** 按钮上是否显示筛选项名称；关闭后只显示当前值。默认显示。 */
  showLabel?: boolean;
  /** 当前选中值；'all' 或空串表示未筛选。 */
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  /** 展开后显示搜索框。 */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** 按钮与选项左侧预留品牌图标槽位。 */
  reserveMark?: boolean;
  /** 展开弹层的 DOM id。 */
  id?: string;
  /** 按钮的无障碍名称；默认使用 label。 */
  ariaLabel?: string;
  /** 撑满父容器宽度，供列表筛选区使用。 */
  fullWidth?: boolean;
  className?: string;
}

interface FilterGroup {
  name: string;
  items: FilterOption[];
}

function useFilterGroups(options: FilterOption[], query: string) {
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options;
    return options.filter((option) =>
      option.label.toLowerCase().includes(normalized),
    );
  }, [options, query]);

  const groups = useMemo(() => {
    const result: FilterGroup[] = [];
    filtered.forEach((option) => {
      const name = option.group || '';
      let group = result.find((item) => item.name === name);
      if (!group) {
        group = { name, items: [] };
        result.push(group);
      }
      group.items.push(option);
    });
    return result;
  }, [filtered]);

  return { filtered, groups };
}

function useFilterMenuEffects(
  open: boolean,
  searchable: boolean,
  rootRef: RefObject<HTMLDivElement>,
  searchRef: RefObject<HTMLInputElement>,
  closeMenu: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMenu();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, rootRef, closeMenu]);

  useEffect(() => {
    if (open && searchable) searchRef.current?.focus();
  }, [open, searchable, searchRef]);
}

function FilterMenuButton({
  label,
  showLabel,
  selectedLabel,
  brandProvider,
  reserveMark,
  active,
  open,
  ariaLabel,
  onClick,
}: {
  label: string;
  showLabel: boolean;
  selectedLabel: string;
  brandProvider?: string;
  reserveMark: boolean;
  active: boolean;
  open: boolean;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <UiButton
      type="button"
      variant="unstyled"
      className={`ui-filter-btn ${open ? 'is-open' : ''} ${active ? 'is-active' : ''}`}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {reserveMark ? (
        <span className="ui-filter-mark">
          {brandProvider ? <BrandMark provider={brandProvider} /> : null}
        </span>
      ) : null}
      {showLabel ? <span className="ui-filter-label">{label}</span> : null}
      <span className={`ui-filter-value ${showLabel ? '' : 'is-solo'}`}>
        {selectedLabel}
      </span>
      <ChevronDown size={12} className="ui-filter-icon" aria-hidden="true" />
    </UiButton>
  );
}

function FilterResults({
  groups,
  query,
  value,
  onSelect,
}: {
  groups: FilterGroup[];
  query: string;
  value: string;
  onSelect: (value: string) => void;
}) {
  return (
    <div className="ui-filter-list">
      {groups.map((group) => (
        <div key={group.name || 'default'}>
          {group.name && !query.trim() ? (
            <div className="ui-filter-group">{group.name}</div>
          ) : null}

          {group.items.map((option) => {
            const itemActive = option.value === value;
            return (
              <UiButton
                key={option.value}
                type="button"
                variant="unstyled"
                className={`ui-filter-item ${itemActive ? 'is-on' : ''}`}
                role="option"
                aria-selected={itemActive}
                onClick={() => onSelect(option.value)}
              >
                <span className="ui-filter-name">
                  {option.brandProvider ? (
                    <BrandMark provider={option.brandProvider} />
                  ) : null}
                  <span title={option.label}>{option.label}</span>
                </span>
                {itemActive ? (
                  <Check
                    size={11}
                    className="ui-filter-check"
                    aria-hidden="true"
                  />
                ) : null}
              </UiButton>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function FilterPopup({
  id,
  reserveMark,
  searchable,
  searchPlaceholder,
  query,
  onQueryChange,
  searchRef,
  groups,
  value,
  filteredCount,
  onSelect,
}: {
  id?: string;
  reserveMark: boolean;
  searchable: boolean;
  searchPlaceholder: string;
  query: string;
  onQueryChange: (value: string) => void;
  searchRef: RefObject<HTMLInputElement>;
  groups: FilterGroup[];
  value: string;
  filteredCount: number;
  onSelect: (value: string) => void;
}) {
  return (
    <div
      className={`ui-filter-pop ${reserveMark ? 'is-prov' : ''}`}
      role="listbox"
      id={id}
    >
      {searchable ? (
        <div className="ui-filter-search">
          <Search size={13} aria-hidden="true" />
          <UiInput
            ref={searchRef}
            type="text"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            autoComplete="off"
          />
        </div>
      ) : null}

      <FilterResults
        groups={groups}
        query={query}
        value={value}
        onSelect={onSelect}
      />

      {!filteredCount ? <p className="ui-filter-empty">没有匹配的选项</p> : null}
    </div>
  );
}

/**
 * 项目统一的筛选选择器。
 *
 * 采用“筛选项 + 当前值 + 箭头”的按钮形态，支持搜索、分组、数量、选中勾选态；
 * 用户管理与模型中心共用同一套视觉与交互，避免原生 select 与自定义弹层混用。
 */
export default function FilterMenu({
  label,
  showLabel = true,
  value,
  options,
  onChange,
  searchable = false,
  searchPlaceholder = '搜索',
  reserveMark = false,
  id,
  ariaLabel,
  fullWidth = false,
  className = '',
}: FilterMenuProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setQuery('');
  }, []);

  const openMenu = useCallback(() => {
    setQuery('');
    setOpen(true);
  }, []);

  useFilterMenuEffects(open, searchable, rootRef, searchRef, closeMenu);

  const selected = options.find((option) => option.value === value);
  const active = Boolean(value) && value !== 'all';
  const { filtered, groups } = useFilterGroups(options, query);

  const handleSelect = (nextValue: string) => {
    onChange(nextValue);
    closeMenu();
  };

  const toggleMenu = () => {
    if (open) closeMenu();
    else openMenu();
  };

  return (
    <div
      ref={rootRef}
      className={`ui-filter-menu ${fullWidth ? 'is-full' : ''} ${className}`.trim()}
    >
      <FilterMenuButton
        label={label}
        showLabel={showLabel}
        selectedLabel={selected?.label || '全部'}
        brandProvider={selected?.brandProvider}
        reserveMark={reserveMark}
        active={active}
        open={open}
        ariaLabel={ariaLabel ?? label}
        onClick={toggleMenu}
      />

      {open ? (
        <FilterPopup
          id={id}
          reserveMark={reserveMark}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
          query={query}
          onQueryChange={setQuery}
          searchRef={searchRef}
          groups={groups}
          value={value}
          filteredCount={filtered.length}
          onSelect={handleSelect}
        />
      ) : null}
    </div>
  );
}
