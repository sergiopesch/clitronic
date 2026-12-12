import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { matchReferencePhoto } from '@/lib/ui/reference-photos';

test('component and scene queries have local JPEG references with source and license information', () => {
  for (const query of [
    'Arduino UNO R3 development board closeup photo',
    'esp32 board',
    'raspberry pi pico',
    'Raspberry Pi 4 Model B',
    'solderless breadboard closeup electronics',
    'through-hole resistor electronics component closeup',
    'red LED',
    'electrolytic capacitor',
    'DHT11 sensor module',
    'HC-SR04 ultrasonic distance sensor module closeup',
    'TMP36',
    'pegboard oscilloscope soldering station component drawers',
    'patch panel poe switch cable labels service loops',
    'esp32 breadboard jumper wires oscilloscope',
  ]) {
    const photo = matchReferencePhoto(query);
    assert.ok(photo, query);
    assert.match(photo.src, /^\/references\/[a-z0-9-]+\.jpg$/);
    const file = readFileSync(new URL(`../public${photo.src}`, import.meta.url));
    assert.equal(file.subarray(0, 3).toString('hex'), 'ffd8ff');
    assert.equal(new URL(photo.source).hostname, 'commons.wikimedia.org');
    assert.ok(photo.author && photo.license);
    if (photo.license !== 'Public domain') {
      assert.ok(photo.licenseUrl);
      assert.equal(new URL(photo.licenseUrl).hostname, 'creativecommons.org');
    }
  }
  assert.equal(matchReferencePhoto('Arduino')?.label, 'Arduino Uno R3');
});

test('technical scenes use full setups with captions limited to visible equipment', () => {
  const prototype = matchReferencePhoto('ESP32 breadboard jumper wires oscilloscope');
  assert.equal(prototype?.src, '/references/esp32-prototype.jpg');
  assert.match(prototype.label, /OLED and USB power meter/);
  assert.doesNotMatch(prototype.label, /oscilloscope|sensor/i);
  const rack = matchReferencePhoto('patch panel poe switch cable labels service loops');
  assert.equal(rack?.src, '/references/network-rack.jpg');
  assert.doesNotMatch(rack.label, /poe/i);
  const bench = matchReferencePhoto('pegboard oscilloscope soldering station component drawers');
  assert.equal(bench?.src, '/references/workbench.jpg');
});

test('do not substitute a generic board or component for a variant, circuit or scene', () => {
  for (const query of [
    'Arduino Uno R4',
    'Arduino Nano',
    'ESP32-S3',
    'ESP32 breadboard jumper wires oscilloscope and display',
    'ESP32 sensors on a breadboard',
    'Raspberry Pi Pico W',
    'ceramic capacitor',
    'variable resistor',
    'LED circuit',
    'DHT22',
    'https://example.org/arduino',
  ]) {
    assert.equal(matchReferencePhoto(query), null, query);
  }
});
