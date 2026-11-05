const fs = require('fs');

const replacementText = `### Mode 1: Fully Autonomous Mobile Pipeline (AI Agent Automation)
Use when the user wants an AI agent to handle the entire screenshot process automatically from an active Android emulator, physical phone, or iOS simulator without any manual screen capturing:

1. **Agent Action - Detect Device & App**:
   - Check connected device: \`adb devices\`
   - Detect running app package: \`adb shell "dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'"\`
2. **Agent Action - Configure Pipeline**:
   - Verify or populate \`pipeline.config.json\` with target \`appId\`, credentials, branding colors, and screen capture goals.
3. **Agent Action - Autonomous Screen Capture**:
   - Run headless capture engine: \`npx tsx scripts/agent-executor.ts\` (or \`npm run pipeline:quick\`)
   - The agent handles splash screens, auto-login, soft keyboard dismissal (\`KEYCODE_BACK\`), tab bar transitions, and keypad/modal screens automatically.
4. **Agent Action - Cross-Platform System Bar Sanitization**:
   - Automatically executes \`scripts/system-bar-cropper.ts\` on every captured screenshot.
   - For Android source: crops top Android status bar (~98px) and bottom navigation bar (~110px), generating clean \`slide-X-ios.png\` for iPhone/iPad frames, and \`slide-X-android.png\` for Android.
   - For iOS source: crops Dynamic Island / notch and home indicator bar for Android frames.
5. **Agent Action - AI Vision Marketing Copywriting**:
   - Runs \`scripts/vision-copywriter.ts\` to inspect screenshots and generate punchy headlines, top labels, and feature subtext (via Gemini Vision API or offline semantic UI engine).
6. **Agent Action - Dual-Deck State Generation**:
   - Runs \`scripts/generate-project-state.ts\` to output \`app-store-screenshots.json\`.
   - Populates \`slidesByDevice.iphone\` with \`-ios.png\` assets and \`slidesByDevice.android\` with \`-android.png\` assets.
7. **Agent Action - Launch Preview Editor**:
   - Launches \`template/\` Next.js server via \`npm run editor:dev\` at \`http://localhost:3000\` for user review and 1-click export.

`;

['.agents/skills/app-store-screenshots/SKILL.md', 'skills/app-store-screenshots/SKILL.md'].forEach(file => {
  if (fs.existsSync(file)) {
    let content = fs.readFileSync(file, 'utf8');
    const startIdx = content.indexOf('### Mode 1: Autonomous Dynamic Mobile Pipeline');
    const endIdx = content.indexOf('### Mode 2: Static Editor Scaffolding');
    if (startIdx !== -1 && endIdx !== -1) {
      content = content.substring(0, startIdx) + replacementText + content.substring(endIdx);
      fs.writeFileSync(file, content, 'utf8');
      console.log('Successfully updated', file);
    } else {
      console.log('Indices not found in', file);
    }
  }
});

