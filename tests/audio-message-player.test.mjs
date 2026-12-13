import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';

const fileName = 'components/features/community/AudioMessagePlayer.tsx';
const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
  fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
});

// Replay media events through the actual player and inspect the rendered clock and slider.
function player(durationHint, src = 'blob:preview') {
  const state = [];
  let cursor;
  const media = { currentTime: 0, duration: NaN, buffered: { length: 0 } };
  const hooks = {
    useId: () => 'voice', useEffect() {},
    useRef: initial => ({ current: initial === null ? media : initial }),
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
  };
  const imports = { react: hooks, 'react/jsx-runtime': jsx, '@heroui/react': { Slider: { Track: 'track', Fill: 'fill', Thumb: 'thumb' } } };
  const exports = {};
  new Function('exports', 'require', outputText)(exports, key => imports[key] ?? {});
  function* walk(node) {
    if (Array.isArray(node)) for (const child of node) yield* walk(child);
    if (node?.props) { yield node; yield* walk(node.props.children); }
  }
  return () => {
    cursor = 0;
    const nodes = [...walk(exports.AudioMessagePlayer({ src, durationHint, name: 'Voice note 123.webm' }))];
    const audio = nodes.find(n => n.type === 'audio').props;
    const slider = nodes.find(n => n.props['aria-label'] === 'Audio playback position').props;
    const clock = nodes.find(n => Array.isArray(n.props.children) && n.props.children.some(child => child?.props?.children === '/'));
    return { media, audio, slider, total: clock.props.children.at(-1) };
  };
}

test('a short first fragment cannot shrink the ten-second preview or the delivered message', () => {
  for (const src of ['blob:preview', 'https://delivery.invalid/note.mp3']) {
    const render = player(10, src);
    const { media, audio } = render();
    media.duration = 0.98;
    audio.onLoadedMetadata();
    assert.equal(render().total, '0:10');
    assert.equal(render().slider.maxValue, 10);
    render().slider.onChangeEnd(8.5);
    assert.equal(media.currentTime, 8.5);
    render().audio.onTimeUpdate();
    assert.equal(render().slider.value, 8.5);
    assert.equal(render().total, '0:10');
  }
});

test('old one-second metadata recovers from buffered audio and stays correct on replay', () => {
  const render = player(1, 'https://delivery.invalid/legacy.mp3');
  const { media, audio } = render();
  assert.equal(audio.preload, 'metadata');
  media.duration = 1;
  media.buffered = { length: 2, end: i => [0.98, 9.96][i] };
  audio.onProgress();
  assert.equal(render().total, '0:10');
  assert.equal(render().slider.maxValue, 9.96);
  media.buffered = { length: 0 };
  render().audio.onDurationChange();
  render().audio.onEnded();
  assert.equal(render().total, '0:10');
  assert.equal(render().slider.value, 0);
});

test('unknown durations stay unset until finite metadata or a playback position is available', () => {
  const render = player(NaN);
  const { media, audio } = render();
  media.duration = Infinity;
  audio.onLoadedMetadata();
  assert.equal(render().total, '–:––');
  assert.equal(render().slider.isDisabled, true);
  media.currentTime = 4.1;
  render().audio.onTimeUpdate();
  assert.equal(render().slider.maxValue, 4.1);
  media.duration = 59.97;
  render().audio.onDurationChange();
  assert.equal(render().total, '1:00');
});
