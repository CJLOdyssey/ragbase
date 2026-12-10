import type {
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';
import type { KeyItem } from '@/data/keys';
import type { Props, TestState, ProviderOption } from './editor_dialog_config';

export interface EditorDialogViewProps extends Props {
  provider: string;
  setProvider: (value: string) => void;
  apiKey: string;
  setApiKey: (value: string) => void;
  baseUrl: string;
  setBaseUrl: (value: string) => void;
  models: string[];
  setModels: (value: string[]) => void;
  selectedModel: string;
  setSelectedModel: (value: string) => void;
  modelSuggestions: string[];
  setModelSuggestions: (value: string[]) => void;
  modelSelectOpen: boolean;
  setModelSelectOpen: (value: boolean) => void;
  fetchingModels: boolean;
  setFetchingModels: (value: boolean) => void;
  modelFetchError: string;
  setModelFetchError: (value: string) => void;
  type: import('./meta').ModelPurpose;
  caps: import('./editor_dialog_config').AdvancedCap[];
  ctxIn: string;
  setCtxIn: (value: string) => void;
  ctxOut: string;
  setCtxOut: (value: string) => void;
  params: Record<string, string>;
  setParams: (
    value:
      | Record<string, string>
      | ((current: Record<string, string>) => Record<string, string>),
  ) => void;
  showParams: boolean;
  setShowParams: (value: boolean | ((current: boolean) => boolean)) => void;
  scrollbar: { visible: boolean; top: number; height: number };
  showKey: boolean;
  setShowKey: (value: boolean | ((current: boolean) => boolean)) => void;
  providerOpen: boolean;
  setProviderOpen: (value: boolean | ((current: boolean) => boolean)) => void;
  providerQuery: string;
  setProviderQuery: (value: string) => void;
  formError: string;
  setFormError: (value: string) => void;
  paramError: string;
  setParamError: (value: string) => void;
  test: TestState;
  setTest: (value: TestState) => void;
  /** 密钥级（不绑定模型）连通测试的状态与触发入口。 */
  keyTest: TestState;
  runKeyTest: () => Promise<void>;
  providerRef: RefObject<HTMLDivElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  formRef: RefObject<HTMLFormElement | null>;
  railRef: RefObject<HTMLDivElement | null>;
  keyRef: RefObject<HTMLInputElement | null>;
  /** 使进行中的「拉取模型列表」请求作废；ref 只在 EditorDialog 内部持有，
      视图层通过回调触发，避免直接改写 props 上的 ref（React 编译器规则禁止）。 */
  onBumpModelFetchSeq: () => void;
  selectedProvider: ProviderOption;
  filteredProviders: ProviderOption[];
  providerGroups: Array<{ name: string; options: ProviderOption[] }>;
  savedKeyHint: string;
  savedKeyTail: string;
  savedKeyLabel: string;
  renaming: boolean;
  renameValue: string;
  renameNotice: string;
  renameDuplicate: boolean;
  renameBusy: boolean;
  setRenameValue: (value: string) => void;
  startRename: () => void;
  cancelRename: () => void;
  commitRename: () => Promise<void>;
  selectedModels: string[];
  modelOptions: string[];
  loadModels: () => Promise<void>;
  runTest: () => Promise<void>;
  changeType: (value: import('./meta').ModelPurpose) => void;
  toggleCap: (value: import('./editor_dialog_config').AdvancedCap) => void;
  selectEditModel: (value: string) => void;
  submit: () => Promise<void>;
  handleCardKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  startThumbDrag: (event: ReactPointerEvent<HTMLDivElement>) => void;
  moveThumbDrag: (event: ReactPointerEvent<HTMLDivElement>) => void;
  endThumbDrag: (event: ReactPointerEvent<HTMLDivElement>) => void;
  jumpToTrackPoint: (event: ReactPointerEvent<HTMLDivElement>) => void;
  initialKey: KeyItem | null;
}
