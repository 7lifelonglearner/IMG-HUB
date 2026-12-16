import { describe, expect, it } from 'vitest';
import { clock, countLabel, hasCodec, spoken, verdict, VIDEO, videoMime } from '../../src/lib/video';

describe('vidéos', () => {
  it('reconnaît le type à enregistrer', () => {
    expect(videoMime('video/mp4')).toBe('video/mp4');
    expect(videoMime('video/quicktime')).toBe('video/mp4');
    expect(videoMime('video/webm;codecs=vp9')).toBe('video/webm');
    expect(videoMime('', 'IMG_0042.MOV')).toBe('video/mp4');
    expect(videoMime('', 'cours.webm')).toBe('video/webm');
    expect(videoMime('video/x-matroska', 'a.mkv')).toBeNull();
    expect(videoMime('image/jpeg')).toBeNull();
  });

  it('décide quoi faire d’une vidéo choisie', () => {
    expect(verdict(10e6, 90, false)).toBe('telle-quelle');
    expect(verdict(VIDEO.maxBytes + 1, 90, false)).toBe('alleger');
    expect(verdict(5e6, 30, true)).toBe('alleger');
    expect(verdict(5e6, 183, false)).toBe('telle-quelle'); // tolérance de 5 s
    expect(verdict(5e6, 186, false)).toMatchObject({ kind: 'trop-longue' });
    expect(verdict(5e6, NaN, false)).toMatchObject({ kind: 'illisible' });
    expect(verdict(5e6, 0, false)).toMatchObject({ kind: 'illisible' });
  });

  it('repère le HEVC des iPhone', () => {
    const tag = (s: string) => new Uint8Array([0, 0, ...[...s].map((c) => c.charCodeAt(0)), 0]);
    expect(hasCodec(tag('hvc1'))).toBe(true);
    expect(hasCodec(tag('hev1'))).toBe(true);
    expect(hasCodec(tag('avc1'))).toBe(false);
    expect(hasCodec(tag('hvc'))).toBe(false);
  });

  it('écrit les durées', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(65.4)).toBe('1:05');
    expect(clock(180)).toBe('3:00');
    expect(spoken(40)).toBe('40 s');
    expect(spoken(125)).toBe('2 min 05');
  });

  it('compte photos et vidéos', () => {
    expect(countLabel([{}, {}, { media: 'video' }])).toBe('2 photos et 1 vidéo');
    expect(countLabel([{ media: 'photo' }])).toBe('1 photo');
    expect(countLabel([{ media: 'video' }, { media: 'video' }])).toBe('2 vidéos');
  });
});
