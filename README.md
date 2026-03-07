# Auralis

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

A premium Windows desktop dictation app built with Electron. Auralis records your voice, sends the audio to Gemini for transcription, and can paste the result directly into the app you were using.

## Features

- Floating dictation island with quick record and processing states
- Premium Control Center for settings and diagnostics
- Global hotkeys for normal dictation and quick mode
- Quick mode hold-to-record, release-to-transcribe workflow
- Auto-paste back into the previously focused app
- Output language selection
- Optional grammar and punctuation polishing
- Custom instruction box for style rules
- Local API key entry so each user brings their own Gemini API key

## Screenshot

Screenshot placeholder: add Control Center and floating island screenshots here.

## How To Use

1. Download and run the latest Windows installer for Auralis.
2. Open Auralis after installation.
3. Get your Gemini API key from [Google AI Studio](https://aistudio.google.com/).
4. In Google AI Studio, create an API key and copy it.
5. In Auralis Control Center, paste that key into the `Gemini API Key` field and save it.
6. Test the API from the app, then start dictating.

Important:

- Auralis does not ship with an API key.
- Every user must use their own Google AI Studio key for the app to function.

## Installation

If you are using Auralis as an end user, install it from the Windows installer provided with the project release.

## Development Setup

```bash
git clone <your-repo-url>
cd auralis
npm install
npm start
```

## Development Notes

- The app currently targets Windows-first behavior.
- API keys are stored locally on the user's machine and are not embedded in the installer.
- Packaging output is generated into `release/` and is intentionally ignored by git.

## License

This project is licensed under the [MIT License](./LICENSE).
