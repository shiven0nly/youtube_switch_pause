# ⏸️ YT FocusPause

**YT FocusPause** is a high-performance Chrome extension designed to intelligently manage YouTube video playback. It automatically pauses videos when you switch tabs or minimize the window and seamlessly resumes them when you return.

Built for power users, it respects your manual intent, skips pausing during ads, and stays out of the way when you're in Picture-in-Picture mode.

---

## ✨ Key Features

- **🚀 Intelligent Auto-Pause/Resume:** Instantly pauses YouTube videos when the tab loses focus and resumes upon return.
- **🛡️ Ad Protection:** Never interrupts YouTube ads. The extension waits until the ad is over before applying its logic.
- **🖼️ PiP Awareness:** If you're using Picture-in-Picture mode, the extension stays quiet so you can keep watching while browsing other tabs.
- **🎯 Respects Manual Intent:** If you manually pause a video, it won't auto-resume when you return to the tab. It remembers your most recent manual action.
- **⚡ SPA Optimization:** Handles YouTube's Single Page Application (SPA) architecture flawlessly. Navigation between videos is detected without page reloads.
- **🔋 Zero Friction:** Ultra-lightweight background service worker and content scripts ensure minimal resource usage.

---

## 🛠️ Installation & Setup

To install **YT FocusPause** in your browser, follow these simple steps:

### 1. Download the Project
Download this repository as a `.zip` file and extract it, or clone it using Git:
```bash
git clone https://github.com/shive/youtube_switch_pause.git
```

### 2. Open Chrome Extensions Page
In your Google Chrome browser, navigate to:
`chrome://extensions/`

### 3. Enable Developer Mode
Locate the **Developer mode** toggle in the top-right corner and turn it **ON**.

### 4. Load the Extension
1. Click the **Load unpacked** button that appears.
2. Select the extracted folder (the directory containing `manifest.json`).
3. The extension icon should now appear in your browser toolbar!

---

## 🎮 How to Use

Once installed, **YT FocusPause** works automatically on all `youtube.com/*` pages.

- **Toggle On/Off:** Click the extension icon in the toolbar to open the popup. Use the switch to enable or disable the auto-pause functionality globally.
- **Status Indicator:** The popup shows you whether the extension is currently active and optimized for your session.

---

## 📂 Project Structure

- **`background/`**: Contains the service worker for cross-window and cross-tab focus tracking.
- **`content/`**: Holds the logic injected into YouTube pages to control the video player.
- **`popup/`**: The modern, glassmorphic UI for controlling extension settings.
- **`icons/`**: High-resolution assets for the browser interface.
- **`manifest.json`**: Core configuration for Chrome's Manifest V3.

---

## 📜 License

This project is licensed under the MIT License. Feel free to use, modify, and distribute it as you see fit.

---
