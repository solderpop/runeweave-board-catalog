// A board's coreIndexUrl decides where its toolchain is downloaded from, and
// what is downloaded runs on people's machines. Each index is allowed by its
// exact address, so a new one is a change a reviewer sees.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const TRUSTED = new Set([
  'https://arduino.esp8266.com/stable/package_esp8266com_index.json',
  'https://espressif.github.io/arduino-esp32/package_esp32_index.json',
  'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json',
  'https://raw.githubusercontent.com/sparkfun/Arduino_Boards/main/IDE_Board_Manager/package_sparkfun_index.json',
]);

test('every coreIndexUrl is a trusted package index', () => {
  const boards = path.join(import.meta.dirname, '..', 'boards');
  for (const file of readdirSync(boards, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.json')) continue;
    const { coreIndexUrl } = JSON.parse(readFileSync(path.join(boards, file), 'utf8'));
    if (coreIndexUrl !== undefined) {
      assert.ok(TRUSTED.has(coreIndexUrl), `${file}: ${coreIndexUrl} is not a trusted package index`);
    }
  }
});
