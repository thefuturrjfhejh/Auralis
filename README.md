# Auralis

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

A premium Windows desktop dictation app built with Electron. Auralis records your voice, sends the audio to the latest and lightest Gemini model for transcription, and can paste the result directly into the app you were using. (Make sure the text box is selected)

## Download

- Recommended Windows installer: [Auralis Setup 0.1.0.exe](https://github.com/thefuturrjfhejh/Auralis/releases/download/v0.1.0/Auralis%20Setup%200.1.0.exe)
- Portable build: [Auralis 0.1.0.exe](https://github.com/thefuturrjfhejh/Auralis/releases/download/v0.1.0/Auralis%200.1.0.exe)

Most users should download the installer first.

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

<img width="1342" height="957" alt="image" src="https://github.com/user-attachments/assets/dbafcd3a-37b1-4e4d-9cf7-24aef9b43b15" /> 
<img width="1233" height="841" alt="image" src="https://github.com/user-attachments/assets/791dc30e-f06d-4f12-b769-7d27684e7b45" />



## How To Use

1. Download and run [Auralis Setup 0.1.0.exe](https://github.com/thefuturrjfhejh/Auralis/releases/download/v0.1.0/Auralis%20Setup%200.1.0.exe).
2. Open Auralis after installation. It should appear on your desktop/home screen.
3. Get your Gemini API key from [Google AI Studio](https://aistudio.google.com/).
CLICK ON GET API KEY: <img width="956" height="788" alt="image" src="https://github.com/user-attachments/assets/b1d5f92c-55f1-43cd-aadf-b2043edc19c8" />
THEN USE YOUR EXISTING API KEY OR CREATE A FREE API KEY: <img width="1891" height="621" alt="image" src="https://github.com/user-attachments/assets/0999c102-7a14-4c00-b64a-502979a87570" />

4. In Google AI Studio, create an API key and copy it.
5. In Auralis Control Center, paste that key into the `Gemini API Key` field and save it.
<img width="1266" height="955" alt="image" src="https://github.com/user-attachments/assets/cc5e53d9-1f7c-463b-8028-c7092428fb6a" /> 

6. Test the API from the app, then start dictating.

Important:

- Auralis does NOT ship with an API key.
- Every user must use their own Google AI Studio key for the app to function(ITS FREE).

## Installation

End users should install Auralis using the Windows installer:

- [Auralis Setup 0.1.0.exe](https://github.com/thefuturrjfhejh/Auralis/releases/download/v0.1.0/Auralis%20Setup%200.1.0.exe)

Alternative:

- [Auralis 0.1.0.exe](https://github.com/thefuturrjfhejh/Auralis/releases/download/v0.1.0/Auralis%200.1.0.exe) for a portable single-file build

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
