import { useLayoutEffect, type RefObject } from 'react';
import type { GameActions, TouchZone } from '@app/hudStore';

/** Keep DOM measurements and React state updates out of the render loop. */
export function useTouchZones(pad: RefObject<HTMLDivElement | null>, controls: RefObject<HTMLDivElement | null>,
  watch: GameActions['watchTouchZones'], layout: string): void {
  useLayoutEffect(() => {
    const field = pad.current, group = controls.current;
    if (!field || !group || !watch) return;
    const nodes = Array.from(group.querySelectorAll('button')) as HTMLElement[];
    const rail = field.parentElement?.querySelector<HTMLElement>('.fs-slim-hud');
    if (rail) nodes.push(rail);
    const zones: TouchZone[] = nodes.map(node => ({
      left: 0, top: 0, right: 0, bottom: 0,
      showOverlap(kind) {
        if (node.dataset.near !== kind) node.dataset.near = kind;
      },
    }));
    const measure = () => {
      const origin = field.getBoundingClientRect();
      if (origin.width < 1 || origin.height < 1) return;
      nodes.forEach((node, i) => {
        const rect = node.getBoundingClientRect();
        const zone = zones[i]!;
        zone.left = (rect.left - origin.left) / origin.width;
        zone.right = (rect.right - origin.left) / origin.width;
        zone.top = (rect.top - origin.top) / origin.height;
        zone.bottom = (rect.bottom - origin.top) / origin.height;
        if (zone.bottom <= 0) zone.showOverlap('clear');
      });
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const node of [field, group, ...nodes]) ro?.observe(node);
    window.addEventListener('resize', measure);
    const release = watch(zones);
    return () => {
      release();
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      for (const node of nodes) delete node.dataset.near;
    };
  }, [pad, controls, watch, layout]);
}
