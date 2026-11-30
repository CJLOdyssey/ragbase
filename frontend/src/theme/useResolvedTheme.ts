import { useEffect, useState } from 'react';
import type { Theme } from '../contexts/SettingsContext';

function useSystemPrefersDark(active: boolean): boolean {
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  useEffect(() => {
    if (!active) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [active]);

  return systemDark;
}

// system 主题跟随操作系统深色偏好，不按固定的 dark 判断。
export function useResolvedIsDark(theme: Theme): boolean {
  const systemDark = useSystemPrefersDark(theme === 'system');
  return theme === 'dark' || (theme === 'system' && systemDark);
}
