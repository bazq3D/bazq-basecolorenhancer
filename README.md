# bazq - Base Color Enhancer

A lightweight, high-performance desktop application built with Electron, WebGL, and Vite to blend Base Color maps and Normal Map details in real-time. Designed specifically for texture artists, GTA V / FiveM developers, and game designers to quickly enhance raw base textures with normal map detail overlays.

---

## ✨ Features

- **🌐 Dual Texture Import:** Drag and drop or choose PNG, JPG, or DDS formats for both Base Color and Normal Map slots.
- **🎨 Interactive Levels Adjustment:**
  - Fine-tune adjustments on individual **Red** and **Green** channels.
  - **Linked (Master) Mode:** Shift both channels proportionally from their distinct positions, retaining relative offsets.
  - **Ghost Sliders:** Read-only Red and Green thumbs inside the Linked tab show individual channel values at a glance.
- **📊 Real-time Histogram:** Fast, O(1) CPU LUT mapping renders dynamic Red and Green channel histograms in real-time as you slide control parameters.
- **↕️ Split-Screen Viewport Comparison:** Drag a dikey (vertical) yellow slider across the viewport to compare the original unedited texture (left) and the edited texture (right) pixel-for-pixel at any zoom scale.
- **⚙️ Deep DDS Squeezing (texconv integration):**
  - **Formats:** Export to clean PNG or DirectDraw Surface (DDS) compressed as **BC7**, **BC3**, **BC1**, or **BC5** (industry standard for normal maps).
  - **Quality Control:** Choose between Fast, Normal, and Best compression profiles.
  - **Resolution Scale Clamping:** Export at 100%, 50%, 25%, or clamp max dimensions to 2048px/1024px while keeping aspect ratio.
  - **Mipmaps:** Option to auto-generate mipmaps.
- **💾 LocalStorage Preferences:** Your export format, compression settings, mipmap selection, resolution scale, compression quality, and level parameters are saved instantly and restore on next app launch.
- **🪄 Premium Branding:** Outfitted with custom Outfit typography, sleek dark mode themes, and a custom Magic Wand branding icon.

---

## 🛠️ Development & Building

### Prerequisites

- [Node.js](https://nodejs.org/) (v16+ recommended)
- Windows OS (required for the bundled `texconv.exe` DDS compressor engine)

### Installation

Clone the repository and install npm packages:

```bash
npm install
```

### Running Locally

To launch the dev environment with Vite HMR and the Electron window running:

```bash
npm run dev
```

### Packaging a Standalone Executable (.exe)

To bundle the frontend assets and compile a standalone, zero-dependency **Portable Windows Executable** that runs directly without an installer (placed inside the `dist-electron/` folder):

```bash
npm run build:exe
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
