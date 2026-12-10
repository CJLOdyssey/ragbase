// 自动生成，请勿手改。源：design/tokens.json v1.2.0
// 与 src/styles/generated/tokens.css 同源：改色只改 tokens.json 后重跑 npm run tokens:build。

export type ThemeMode = 'dark' | 'light';

export interface ThemePalette {
  surface: string;
  surfaceRaised: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  surfaceHover: string;
  danger: string;
  success: string;
  warning: string;
}

export const palette: Record<ThemeMode, ThemePalette> = {
  "dark": {
    "surface": "#0f1117",
    "surfaceRaised": "#1c1e24",
    "textPrimary": "#f1f1f1",
    "textSecondary": "#c7ccd6",
    "border": "rgba(255, 255, 255, 0.12)",
    "surfaceHover": "rgba(255, 255, 255, 0.08)",
    "danger": "#ff9d99",
    "success": "#4cc38a",
    "warning": "#f5c451"
  },
  "light": {
    "surface": "#ffffff",
    "surfaceRaised": "#f7f8fa",
    "textPrimary": "#1a1a2e",
    "textSecondary": "#4b5563",
    "border": "rgba(0, 0, 0, 0.08)",
    "surfaceHover": "rgba(0, 0, 0, 0.06)",
    "danger": "#b42318",
    "success": "#0f6b45",
    "warning": "#825400"
  }
};
