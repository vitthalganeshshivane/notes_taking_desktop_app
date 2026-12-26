export function resolveAppearance(appearancePref) {
  if (appearancePref === 'light' || appearancePref === 'dark') {
    return appearancePref;
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyThemeAttributes(designLanguage, appearancePref) {
  const root = document.documentElement;
  root.setAttribute('data-theme', designLanguage === 'sequoia' ? 'sequoia' : 'liquid-glass');
  root.setAttribute('data-appearance', resolveAppearance(appearancePref));
}
