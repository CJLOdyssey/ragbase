import { useEffect, useState } from 'react';
import { synthesizeSpeech, transcribeAudio } from '@/api/client/audio';
import type { EditorDialogViewProps } from './editor_dialog_view_types';
import {
  ADVANCED_CAPS,
  INPUT_CONTEXT,
  OUTPUT_CONTEXT,
  PARAMS_BY_TYPE,
} from './editor_dialog_config';
import { Icon } from './Icon';
import UiButton from '@/ui/button';
import UiInput from '@/ui/input';

export default function EditorDialogAdvancedSection({
  view,
}: {
  view: EditorDialogViewProps;
}) {
  const {
    caps,
    toggleCap,
    ctxIn,
    setCtxIn,
    ctxOut,
    setCtxOut,
    showParams,
    setShowParams,
    type,
    params,
    setParams,
    paramError,
    setParamError,
    setFormError,
    mode,
    initialKey,
    selectedModel,
  } = view;

  const [speechText, setSpeechText] = useState('你好，这是语音合成测试。');
  const [speechUrl, setSpeechUrl] = useState('');
  const [speechBusy, setSpeechBusy] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const [asrFile, setAsrFile] = useState<File | null>(null);
  const [asrText, setAsrText] = useState('');
  const [asrBusy, setAsrBusy] = useState(false);
  const [asrError, setAsrError] = useState('');

  useEffect(() => {
    return () => {
      if (speechUrl) URL.revokeObjectURL(speechUrl);
    };
  }, [speechUrl]);

  const keyId = initialKey?.id;
  const canTest = mode === 'edit' && Boolean(keyId && selectedModel);

  const runSpeechTest = async () => {
    if (!keyId || !selectedModel || !speechText.trim() || speechBusy) return;
    setSpeechBusy(true);
    setSpeechError('');
    try {
      const parsedSpeed = params.speed ? Number(params.speed) : NaN;
      const { blob } = await synthesizeSpeech({
        key_id: keyId,
        model: selectedModel,
        input: speechText.trim(),
        voice: params.voice || undefined,
        speed: Number.isFinite(parsedSpeed) ? parsedSpeed : undefined,
      });
      const url = URL.createObjectURL(blob);
      setSpeechUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return url;
      });
    } catch {
      setSpeechError('试听失败，请检查模型类型、Key 能力与接口地址');
    } finally {
      setSpeechBusy(false);
    }
  };

  const runTranscriptionTest = async () => {
    if (!keyId || !selectedModel || !asrFile || asrBusy) return;
    setAsrBusy(true);
    setAsrError('');
    setAsrText('');
    try {
      const { text } = await transcribeAudio({
        key_id: keyId,
        model: selectedModel,
        file: asrFile,
        language: params.language || undefined,
      });
      setAsrText(text);
    } catch {
      setAsrError('转写失败，请检查模型类型、Key 能力与音频格式');
    } finally {
      setAsrBusy(false);
    }
  };

  return (
    <>
          <div className="v6-field">
            <div className="v6-label-row">
              <span className="v6-label">高级配置</span>
            </div>
            <div className="v6-caps" role="group" aria-label="高级配置">
              {ADVANCED_CAPS.map((cap) => {
                const checked = caps.includes(cap.key);
                return (
                  <UiButton
                    key={cap.key}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    aria-disabled={cap.available === false}
                    aria-label={cap.label}
                    title={cap.note}
                    disabled={cap.available === false}
                    className={`v6-check ${checked ? 'is-on' : ''} ${cap.available === false ? 'is-disabled' : ''}`}
                    onClick={() => toggleCap(cap.key)}
                  >
                    <span className="v6-check-box">
                      {checked ? <Icon name="i-check" className="i-12" /> : null}
                    </span>
                    <span>{cap.label}</span>
                    {cap.available === false ? (
                      <span className="v6-check-note">未接入</span>
                    ) : null}
                  </UiButton>
                );
              })}
            </div>
            <div className="v6-caps-note">
              标注“未接入”的能力与“未生效”的参数当前仅保存配置，不会影响运行时。
            </div>
          </div>

          <div className="v6-field v6-ctx-field">
            <div className="v6-ctx-col">
              <span className="v6-label">输入上下文</span>
              <div className="v6-chips" role="group" aria-label="输入上下文">
                {INPUT_CONTEXT.map((value) => (
                  <UiButton
                    key={value}
                    type="button"
                    className={`v6-chip ${ctxIn === value ? 'is-on' : ''}`}
                    aria-pressed={ctxIn === value}
                    onClick={() => setCtxIn(value)}
                  >
                    {value}
                  </UiButton>
                ))}
              </div>
            </div>
            <div className="v6-ctx-col">
              <span className="v6-label">输出上下文</span>
              <div className="v6-chips" role="group" aria-label="输出上下文">
                {OUTPUT_CONTEXT.map((value) => (
                  <UiButton
                    key={value}
                    type="button"
                    className={`v6-chip ${ctxOut === value ? 'is-on' : ''}`}
                    aria-pressed={ctxOut === value}
                    onClick={() => setCtxOut(value)}
                  >
                    {value}
                  </UiButton>
                ))}
              </div>
            </div>
          </div>

          <div className="v6-field">
            <UiButton
              type="button"
              className={`v7-adv ${showParams ? 'is-open' : ''}`}
              aria-expanded={showParams}
              onClick={() => setShowParams((current) => !current)}
            >
              <span>调用参数</span>
              <span className="v7-adv-sub">
                {PARAMS_BY_TYPE[type]
                  .slice(0, 4)
                  .map((param) => param.label)
                  .join(' / ')}
              </span>
              <Icon name="i-chev-down" className="i-12 v7-adv-ico" />
            </UiButton>
            {showParams ? (
              <div className="v7-params">
                {PARAMS_BY_TYPE[type].map((param) => (
                  <label
                    key={param.key}
                    className={`v7-pfield ${paramError === param.key ? 'is-invalid' : ''} ${param.available === false ? 'is-disabled' : ''}`}
                    title={param.note}
                  >
                    <span className="v7-pfield-label">
                      {param.label}
                      {param.available === false ? (
                        <span className="v7-pfield-note">未生效</span>
                      ) : null}
                    </span>
                    <UiInput
                      type="text"
                      disabled={param.available === false}
                      inputMode={
                        param.key === 'voice' || param.key === 'language'
                          ? 'text'
                          : 'decimal'
                      }
                      className="v6-input v7-num"
                      value={params[param.key] ?? param.defaultValue}
                      aria-invalid={paramError === param.key}
                      onChange={(event) => {
                        const value = event.target.value;
                        setParams((current) => ({
                          ...current,
                          [param.key]: value,
                        }));
                        if (paramError === param.key) {
                          setParamError('');
                          setFormError('');
                        }
                      }}
                      aria-label={param.label}
                    />
                  </label>
                ))}
              </div>
            ) : null}
          </div>

          {canTest && type === 'tts' ? (
            <div className="v6-field v6-audio-test">
              <span className="v6-label">语音合成试听</span>
              <div className="v6-audio-row">
                <UiInput
                  className="v6-input"
                  value={speechText}
                  maxLength={4096}
                  aria-label="试听文本"
                  onChange={(event) => setSpeechText(event.target.value)}
                />
                <UiButton
                  type="button"
                  className="v6-audio-action"
                  disabled={speechBusy || !speechText.trim()}
                  onClick={runSpeechTest}
                >
                  {speechBusy ? '合成中…' : '试听'}
                </UiButton>
              </div>
              {speechUrl ? (
                <audio
                  className="v6-audio-player"
                  controls
                  aria-label="语音合成试听音频"
                  src={speechUrl}
                />
              ) : null}
              {speechError ? <div className="v6-audio-error">{speechError}</div> : null}
            </div>
          ) : null}

          {canTest && type === 'asr' ? (
            <div className="v6-field v6-audio-test">
              <span className="v6-label">语音识别测试</span>
              <div className="v6-audio-row">
                <UiInput
                  className="v6-audio-file"
                  type="file"
                  accept="audio/*"
                  aria-label="语音识别音频"
                  onChange={(event) => setAsrFile(event.target.files?.[0] || null)}
                />
                <UiButton
                  type="button"
                  className="v6-audio-action"
                  disabled={asrBusy || !asrFile}
                  onClick={runTranscriptionTest}
                >
                  {asrBusy ? '转写中…' : '转写'}
                </UiButton>
              </div>
              {asrText ? <div className="v6-audio-result">{asrText}</div> : null}
              {asrError ? <div className="v6-audio-error">{asrError}</div> : null}
            </div>
          ) : null}

          {mode === 'create' && (type === 'tts' || type === 'asr') ? (
            <div className="v6-audio-tip">保存模型后可在编辑弹窗内试听或转写。</div>
          ) : null}

    </>
  );
}
