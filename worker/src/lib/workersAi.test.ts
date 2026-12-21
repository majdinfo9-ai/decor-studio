import { describe, expect, it } from 'vitest';
import { parseWorkersAiResponse } from './workersAi';

describe('parseWorkersAiResponse', () => {
  it('reads the classic shape', () => {
    const r = parseWorkersAiResponse({ response: null, tool_calls: [{ name: 'add_element', arguments: { type: 'table' } }] });
    expect(r.toolCalls).toEqual([{ name: 'add_element', input: { type: 'table' } }]);
    expect(r.text).toBe('');
  });
  it('reads the OpenAI shape with string arguments', () => {
    const r = parseWorkersAiResponse({ choices: [{ message: { content: 'Done', tool_calls: [{ function: { name: 'remove_element', arguments: '{"elementId":"el_1"}' } }] } }] });
    expect(r.toolCalls).toEqual([{ name: 'remove_element', input: { elementId: 'el_1' } }]);
    expect(r.text).toBe('Done');
  });
  it('recovers a tool call printed as JSON text', () => {
    const r = parseWorkersAiResponse({ response: '{"name":"list_materials","parameters":{"filter":"oak"}}' });
    expect(r.toolCalls).toEqual([{ name: 'list_materials', input: { filter: 'oak' } }]);
  });
  it('returns plain text when there are no tool calls', () => {
    expect(parseWorkersAiResponse({ response: 'Hello' })).toEqual({ text: 'Hello', toolCalls: [] });
  });
});

import { cleanReply } from './workersAi';
describe('cleanReply', () => {
  it('drops tool-call echoes and keeps the sentence', () => {
    expect(cleanReply('Calling tools:\nset_customer_selection {"elementId":"el_1"}\nDone, the countertops are now black marble.')).toBe('Done, the countertops are now black marble.');
  });
  it('leaves normal text alone', () => {
    expect(cleanReply('تم تغيير سطح العمل.')).toBe('تم تغيير سطح العمل.');
  });
});
