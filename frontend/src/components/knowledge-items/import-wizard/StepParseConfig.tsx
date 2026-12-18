import ParseConfigPanel from './ParseConfigPanel';
import type { ImportWizardController } from './useImportWizard';
import type { WizardParserConfig } from './import_wizard_types';

/** 第 2 步：参数设置 —— 只作用于本次导入，随索引请求下发，不写知识库默认值。 */
export default function StepParseConfig({
  wizard,
}: {
  wizard: ImportWizardController;
}) {
  const { config, setConfig } = wizard;

  return (
    <div className="px-6 py-2" data-testid="wizard-config">
      <ParseConfigPanel
        config={config}
        onChange={(patch: Partial<WizardParserConfig>) =>
          setConfig((prev) => ({ ...prev, ...patch }))
        }
      />
    </div>
  );
}