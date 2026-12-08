# Design System

## 1. Two Independent Design Languages

Users can switch instantaneously between **Liquid Glass** and **Sequoia Classic**, combined with **Light**, **Dark**, or **System** appearance, without reloading the app or interrupting editing.

State is driven by `data-theme="liquid-glass | sequoia"` and `data-appearance="light | dark"` attributes on `<html>`.

### Theme A: Liquid Glass (Tahoe-inspired)
- **Navigation Sidebar & Toolbars:** Translucent surfaces (`rgba` + `backdrop-filter: blur(24px) saturate(180%)`) with subtle inner specular highlights and layered depth.
- **Contextual Controls:** Floating bubble menu and popovers use elevated glass materials with soft shadows.
- **Writing Canvas:** Kept visually calm and opaque (`--bg-canvas`) to preserve reading contrast and prevent background distraction, per Apple's distinction between functional materials and content surfaces.

### Theme B: Sequoia Classic
- **Navigation Sidebar:** Restrained, solid-tinted macOS sidebar surface with subtle opacity and crisp 1px hairline separators.
- **Toolbars & Controls:** Clean, flatter macOS toolbar chrome, minimal shadows, and traditional rectangular-rounded selection states.

## 2. Token Architecture (`app/src/renderer/styles/tokens/`)

- `base.css`: Typography, spacing, layout dimensions, radii, and animation curves.
- `light.css`: Light appearance color values.
- `dark.css`: Dark appearance color values.
- `liquid-glass.css`: Liquid Glass material, blur, border, and shadow tokens.
- `sequoia.css`: Sequoia Classic material, separator, and shadow tokens.

## 3. Typography & Layout Proportions

- **UI Font:** `-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", system-ui, sans-serif`
- **Monospace Font:** `"SF Mono", "Cascadia Code", "Consolas", monospace`
- **Default Sidebar Width:** `224px` (resizable `180px`–`340px`, collapsible)
- **Default Notes List Width:** `276px` (resizable `220px`–`420px`)
- **Toolbar Height:** `46px`
- **Writing Canvas Max Measure:** `740px` centered (or wide mode `1040px`)
