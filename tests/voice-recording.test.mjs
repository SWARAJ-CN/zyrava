import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function compile(name) {
  return ts.transpileModule(readFileSync(name, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const recording = compile('lib/voice-recording.ts');
const errors = {};
vm.runInNewContext(compile('lib/user-error.ts'), { exports: errors, Error });
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ noMeter = false, fallback = false } = {}) {
  const state = { events: [], previews: [], errors: [], now: 0, closed: 0, stopped: 0 };
  const track = { readyState: 'live', enabled: true, stop() { this.readyState = 'ended'; state.stopped++; } };
  const input = { getTracks: () => [track], getAudioTracks: () => [track] };
  const permission = new Promise((resolve, reject) => {
    state.grant = () => resolve(input);
    state.deny = () => reject(new DOMException('Private device details', 'NotAllowedError'));
  });
  const meter = { disconnect() { state.disconnected = true; } };
  class AudioContext {
    resume() { return Promise.resolve(); }
    createMediaStreamSource(stream) {
      assert.equal(stream, input);
      return { connect(target) { assert.equal(target, meter); }, disconnect() {} };
    }
    createAnalyser() { return meter; }
    close() { state.closed++; return Promise.resolve(); }
  }
  class Recorder {
    static isTypeSupported(type) { return type === 'audio/mp4'; }
    constructor(stream, options) {
      assert.equal(stream, input);
      if (fallback && options) throw new Error('Encoder options unavailable');
      state.encoder = this;
      this.mimeType = options?.mimeType ?? 'audio/webm;codecs=opus';
      this.state = 'inactive';
    }
    start(...args) { state.startArgs = args; this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
    emit(text, type = this.mimeType) { this.ondataavailable?.({ data: new Blob([text], { type }) }); }
    finish() { this.onstop?.(); }
  }
  const api = {};
  vm.runInNewContext(recording, {
    exports: api, require: name => { assert.equal(name, './user-error'); return errors; }, File, Error,
    navigator: { mediaDevices: { getUserMedia: options => { state.options = options; return permission; } } }, MediaRecorder: Recorder,
    window: { AudioContext: noMeter ? undefined : AudioContext },
    performance: { now: () => state.now },
    setInterval: tick => { state.tick = tick; return 1; },
    clearInterval: () => { state.tick = null; },
  });
  state.api = api;
  state.start = options => api.startVoiceRecording({
    onStart: value => { state.events.push('start'); state.meter = value; },
    onTime: seconds => state.events.push(seconds),
    onProcessing: () => state.events.push('processing'),
    onError: message => state.errors.push(message),
    onPreview: (file, duration) => state.previews.push({ file, duration }),
  }, options);
  return state;
}

test('nearby music uses a short raw microphone capture and releases the stream on automatic stop', async () => {
  const f = fixture();
  f.start({ music: true, meter: false, maxSeconds: 12 });
  f.grant();
  await settle();
  assert.equal(f.options.audio.noiseSuppression, false);
  assert.equal(f.options.audio.echoCancellation, false);
  assert.equal(f.meter, null);
  f.encoder.emit('song');
  f.now = 12000;
  f.tick();
  assert.equal(f.encoder.state, 'inactive');
  f.encoder.finish();
  assert.equal(f.stopped, 1);
  assert.equal(f.previews[0].duration, 12);
});

test('waiting for permission does not count towards hold time or clip duration', async () => {
  const f = fixture();
  const session = f.start();
  f.now = 9000;
  assert.equal(session.elapsed(), 0);
  f.grant();
  await settle();
  f.now += 40;
  assert.equal(session.elapsed(), 40);
  assert.equal(f.meter.fftSize, 2048);
  f.encoder.emit('first');
  f.now += 1210;
  session.stop();
  assert.equal(f.previews.length, 0);
  f.encoder.emit('last');
  f.encoder.finish();
  assert.equal(f.previews.length, 1);
  const { file, duration } = f.previews[0];
  assert.equal(await file.text(), 'firstlast');
  assert.equal(file.type, 'audio/mp4');
  assert.match(file.name, /^Voice note .*\.m4a$/);
  assert.equal(duration, 1.25);
  assert.equal(f.tick, null);
  assert.equal(f.stopped, 1);
  assert.equal(f.closed, 1);
  assert.equal(f.disconnected, true);
});

test('a ten-second note uses one finalized recording and excludes encoder shutdown time', async () => {
  const f = fixture();
  const session = f.start();
  f.grant();
  await settle();
  assert.deepEqual(f.startArgs, []);
  f.now = 10000;
  f.tick();
  session.stop();
  f.now += 1700;
  f.encoder.emit('complete note');
  f.encoder.finish();
  assert.equal(f.previews[0].duration, 10);
  assert.equal(await f.previews[0].file.text(), 'complete note');
});

test('canceling before a permission grant releases the late stream without recording', async () => {
  const f = fixture();
  const session = f.start();
  session.cancel();
  f.grant();
  await settle();
  assert.equal(f.stopped, 1);
  assert.equal(f.closed, 1);
  assert.equal(f.encoder, undefined);
  assert.deepEqual(f.events, []);
  assert.deepEqual(f.errors, []);
});

test('denied microphone access gives actionable feedback without exposing device details', async () => {
  const f = fixture();
  f.start();
  f.deny();
  await settle();
  assert.match(f.errors[0], /allow microphone access/i);
  assert.doesNotMatch(f.errors[0], /private/i);
  assert.equal(f.closed, 1);
});

test('default encoder works without Web Audio and keeps the actual file format', async () => {
  const f = fixture({ noMeter: true, fallback: true });
  const session = f.start();
  f.grant();
  await settle();
  assert.equal(f.meter, null);
  session.stop();
  f.encoder.emit('voice', 'video/webm;codecs=opus');
  f.encoder.finish();
  assert.equal(f.previews[0].file.type, 'audio/webm');
  assert.match(f.previews[0].file.name, /\.webm$/);
  assert.equal(f.previews[0].duration, 1);
});

test('discards, encoder errors and empty files never reach preview', async () => {
  for (const reason of ['discard', 'error', 'empty']) {
    const f = fixture();
    const session = f.start();
    f.grant();
    await settle();
    if (reason === 'error') f.encoder.onerror();
    else if (reason === 'discard') session.cancel();
    else session.stop();
    f.encoder.emit(reason === 'empty' ? '' : 'late audio');
    f.encoder.finish();
    assert.equal(f.previews.length, 0);
    assert.equal(f.errors.length, reason === 'discard' ? 0 : 1);
    assert.equal(f.stopped, 1);
    assert.equal(f.closed, 1);
    assert.equal(f.tick, null);
  }
});

test('the three-minute limit stops recording and still lets the user review it', async () => {
  const f = fixture();
  f.start();
  f.grant();
  await settle();
  f.now = 180000;
  f.tick();
  assert.deepEqual(f.events, ['start', 180, 'processing']);
  f.encoder.emit('recording');
  f.encoder.finish();
  assert.equal(f.previews[0].duration, 180);
  assert.equal(f.stopped, 1);
});

test('the waveform measures signal power and stays flat during silence', () => {
  const { voiceLevel } = fixture().api;
  const level = amplitude => voiceLevel(Float32Array.of(amplitude, -amplitude, amplitude, -amplitude));
  assert.equal(level(0), 0);
  assert.equal(level(0.0001), 0);
  assert.ok(level(0.01) > 0);
  assert.ok(level(0.1) > level(0.01));
  assert.equal(level(1), 1);
});
