import { describe, expect, it } from 'vitest';

import { parseBlock, readSse } from './sse';

function stream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(enc.encode(c));
      controller.close();
    },
  });
}

describe('sse', () => {
  it('parses blocks split across chunks, skipping pings', async () => {
    const out = [];
    for await (const ev of readSse(stream(['event: text\r\ndata: {"a"', ':1}\r\n\r\n: ping\r\n\r\nevent: done\ndata: {}\n\n'])))
      out.push(ev);
    expect(out).toEqual([
      { event: 'text', data: '{"a":1}' },
      { event: 'done', data: '{}' },
    ]);
  });

  it('joins multi-line data and defaults the event name', () => {
    expect(parseBlock('data: a\ndata: b')).toEqual({ event: 'message', data: 'a\nb' });
    expect(parseBlock(': comment only')).toBeNull();
  });
});
