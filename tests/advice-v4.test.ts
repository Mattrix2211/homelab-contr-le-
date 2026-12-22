import { describe, expect, it } from 'vitest';
import { adviceFor, type AdviceNode } from '../backend/src/engines/lifecycle.js';

const n = (id: string, name: string, extra: Partial<AdviceNode> = {}): AdviceNode => ({ id, name, kind: 'container', review: 'proposed', parentId: null, lifecycle: 'proposed', absentSince: null, ...extra });
describe('adviceFor — what to do with a proposal, never applied by itself', () => {
  it('only proposals get advice', () => { expect(adviceFor(n('a', 'x', { review: 'accepted' }), [])).toBeNull(); });
  it('a Compose recreation copy is archived with certainty, and points at the original', () => {
    const orig = n('o', 'cadvisor', { review: 'accepted' });
    const a = adviceFor(n('t', '24d04b3ddbec_cadvisor', { lifecycle: 'temporarily_absent' }), [orig])!;
    expect([a.action, a.certainty, a.matches?.name]).toEqual(['archive', 'certain', 'cadvisor']);
  });
  it('a proposal not seen any more is probably gone; obsolete = certain', () => {
    expect(adviceFor(n('g', 'garminia-', { lifecycle: 'temporarily_absent', absentSince: '2026-12-20T00:00:00Z' }), [])!).toMatchObject({ action: 'archive', certainty: 'probable' });
    expect(adviceFor(n('v', 'voice', { lifecycle: 'obsolete' }), [])!.certainty).toBe('certain');
  });
  it('same Compose service as a validated resource under the same parent: to check (merge), not blindly accepted', () => {
    const acc = n('p', 'Prometheus', { review: 'accepted', parentId: 'h', meta: { composeService: 'prometheus' } });
    expect(adviceFor(n('q', 'monitoring-prometheus-1', { parentId: 'h', meta: { composeService: 'prometheus' } }), [acc])!.action).toBe('check');
  });
  it('a child of a still-proposed host: validate the host first', () => {
    const lxc = n('l', 'Docker', { kind: 'lxc' });
    expect(adviceFor(n('s', 'monitoring', { kind: 'stack', parentId: 'l' }), [lxc])!.action).toBe('check');
  });
  it('a clean, seen proposal is accepted, with the consequence spelled out and no permission granted', () => {
    const a = adviceFor(n('l', 'Docker', { kind: 'lxc', lifecycle: 'discovered' }), [])!;
    expect([a.action, a.certainty]).toEqual(['accept', 'certain']); expect(a.consequence).toContain('Aucune permission');
  });
});
