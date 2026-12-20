import SettingsModal from '../settings/SettingsModal';

interface ModalsProps {
  isSettingsOpen: boolean;
  onCloseSettings: () => void;
}

/**
 * 全局弹层集合。
 *
 * 模型中心已迁为一级页面（/models），不再从这里以 Modal 形式挂载；
 * 入口见底部用户菜单与聊天区模型下拉。
 */
export default function Modals({
  isSettingsOpen,
  onCloseSettings,
}: ModalsProps) {
  return <>{isSettingsOpen && <SettingsModal onClose={onCloseSettings} />}</>;
}
