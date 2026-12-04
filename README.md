# 辞書² DictSquared

An offline Japanese reading overlay for Windows. It runs in the system tray and opens over any game with a keyboard shortcut or a controller combo.

Everything runs on this PC. You only need the internet for the one-time downloads (the dictionary data, the translation model and an AI model if you want one) and for Kotoba deck syncing.

## Setup

```powershell
npm install
npm run build:native   # builds native/out/DsqHelper.exe (.NET 8 SDK) — OCR, capture, controller
npm run build:data     # downloads JMdict/KANJIDIC/Tatoeba and builds _data/out/dict.db + names.db
npm start
```

- **Translator:** go to Settings → Translator and download Opus-MT (about 110 MB) or NLLB. Translations then run offline.
- **AI (optional):** install [Ollama](https://ollama.com) and pick or download a model in Settings → AI. Any OpenAI-compatible local server (LM Studio, llama.cpp, KoboldCpp) also works.
- **OCR:** uses Windows' built-in Japanese OCR. If it's missing, add it in Windows Settings → Time & language → Language → Japanese → Optional features.

## Windows

- **App window:** the full dashboard as a normal window. Open it by clicking the tray icon or 辞² in any panel. Closing it keeps DictSquared in the tray.
- **Overlay:** opened by the shortcuts below, on top of your game. By default the dashboard and screen-text shortcuts open a **half panel** docked to one side.
  - Drag the grip at the top of the half panel to move it.
  - Double-click the grip to dock it again.
  - Settings → Layout → Overlay views sets the dock side, the size and whether shortcuts open the half panel or the full dashboard.

## Shortcuts (defaults — all changeable in Settings → Shortcuts & controller)

| | Keyboard | Controller |
|---|---|---|
| Dashboard | `Ctrl+Alt+D` | `BACK + LB` |
| Screen reader (word selector) | `Ctrl+Alt+S` | `BACK + RB` |
| Screen-text panel | `Ctrl+Alt+T` | `BACK + Y` |

**In the screen reader**

The reader is live: the game stays visible and keeps running underneath, and the text is read again about once a second (Settings → Screen reader). The overlay is left out of screen capture while the reader is open, so it won't show in recordings or streams.

| Action | Keys | Controller |
|---|---|---|
| Move between words | Arrow keys or mouse | D-pad or left stick |
| Jump between lines | — | LB / RB |
| Open the word in the dictionary | Enter | A |
| Add/remove the word in Kotoba | K | Y |
| Copy the word | C | X |
| Close | Esc | B |

**In the dashboard**

| Action | Keys | Controller |
|---|---|---|
| Move around | Arrow keys | D-pad |
| Select | Enter | A |
| Go back | Esc | B |
| Switch tools | — | LB / RB |

## Notes

- **Fullscreen games:** use borderless or windowed fullscreen. Exclusive fullscreen can hide any overlay.
- **Game focus:** the overlay opens without taking focus from the game, because many games pause when they lose it. Its keys (arrows, Enter, Esc, K, C…) are borrowed system-wide only while it is open. It takes focus when you click a text box, or, in a dashboard panel, when the game has locked the mouse (so the mouse works there). The screen reader never takes focus, so the game keeps running while you read, and gives it back when it closes. Turn this off in Settings → General.
- **Controllers:** Xbox pads are read through XInput. Switch pads (Pro Controller, Joy-Con) are read straight from HID, which works even while Steam or the game has them in their full report mode. PlayStation and other controllers are read through the Windows joystick API, with buttons named by their labels (on a Switch pad, A confirms and − is BACK). Either way, the game may still receive the same inputs while the overlay is open.
- **Packaging:** `npm run dist` builds an installer with electron-builder. The packaged app keeps its data in `%APPDATA%\DictSquared`.

## Dev

- `DSQ_OFFSCREEN=1` opens the overlay off-screen so it can be screenshotted over CDP.
- Tools: `tools/cdp.js` and `tools/view.sh`.
