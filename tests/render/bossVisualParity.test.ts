/**
 * Permanent contract test: `BossVisualSpec` <-> `BossDef` parity across ALL 19 bosses
 * (10 Core campaign bosses S1–S10 + 9 Classic campaign bosses C2–C10).
 *
 * Prevents core blast shutters from sticking closed or dormant staged hardpoints from
 * showing premature wrecks due to `armorGroup` / `activeFromPhase` drift between
 * `src/content/bosses/**` and `src/render/bossVisuals*.ts`.
 */
import { describe, expect, it } from 'vitest';
import { BOSSES } from '@content/bosses';
import type { BossDef, BossId } from '@content/types';
import { getBossVisualSpec, getBossVisualSpecForSector, registerBossVisualSpec, unregisterBossVisualSpec } from '@render/bossVisuals';

const ALL_BOSSES: readonly BossDef[] = Object.values(BOSSES);

describe('BossVisualSpec <-> BossDef armorGroup & activeFromPhase parity (all 19 bosses)', () => {
  it('covers all 19 registered bosses (10 Core + 9 Classic) with non-null visual specs', () => {
    expect(ALL_BOSSES).toHaveLength(19);
    for (const def of ALL_BOSSES) {
      expect(getBossVisualSpec(def.id), `missing visual spec for ${def.id}`).not.toBeNull();
    }
  });

  for (const def of ALL_BOSSES) {
    const bossId: BossId = def.id;

    it(`${bossId}: every visual part matches BossDef armorGroup & activeFromPhase, and every core is a valid core part`, () => {
      const spec = getBossVisualSpec(bossId);
      expect(spec, `missing visual spec for ${bossId}`).not.toBeNull();
      if (!spec) return;

      const defPartsById = new Map(def.parts.map((part) => [part.id, part]));
      const drifts: string[] = [];

      for (const specPart of spec.parts) {
        const defPart = defPartsById.get(specPart.partId as typeof def.parts[number]['id']);
        if (!defPart) {
          drifts.push(`${specPart.partId}: missing in BOSSES.${bossId}.parts`);
          continue;
        }
        const specArmorGroup = specPart.armorGroup ?? 0;
        const defArmorGroup = defPart.armorGroup ?? 0;
        if (specArmorGroup !== defArmorGroup) {
          drifts.push(
            `${specPart.partId}: armorGroup visual=${specArmorGroup} != def=${defArmorGroup}`,
          );
        }
        const specActiveFromPhase = specPart.activeFromPhase ?? 0;
        const defActiveFromPhase = defPart.activeFromPhase ?? 0;
        if (specActiveFromPhase !== defActiveFromPhase) {
          drifts.push(
            `${specPart.partId}: activeFromPhase visual=${specActiveFromPhase} != def=${defActiveFromPhase}`,
          );
        }
      }

      for (const specCore of spec.cores) {
        const defCore = defPartsById.get(specCore.corePartId as typeof def.parts[number]['id']);
        if (!defCore) {
          drifts.push(`core ${specCore.corePartId}: missing in BOSSES.${bossId}.parts`);
          continue;
        }
        if (defCore.role !== 'core') {
          drifts.push(`core ${specCore.corePartId}: expected role='core', got '${defCore.role}'`);
        }
        const specCoreGroup = specCore.armorGroup ?? 0;
        const defCoreGroup = defCore.armorGroup ?? 0;
        if (specCoreGroup !== defCoreGroup) {
          drifts.push(
            `core ${specCore.corePartId}: armorGroup visual=${specCoreGroup} != def=${defCoreGroup}`,
          );
        }
        if (specCore.activeFromPhase !== undefined) {
          const defCorePhase = defCore.activeFromPhase ?? 0;
          if (specCore.activeFromPhase !== defCorePhase) {
            drifts.push(
              `core ${specCore.corePartId}: activeFromPhase visual=${specCore.activeFromPhase} != def=${defCorePhase}`,
            );
          }
        }
      }

      expect(drifts, `${bossId} visual/sim spec drift`).toEqual([]);
    });
  }
});

it('gives a re-registered override precedence over earlier overrides in the same sector', () => {
  const spec = getBossVisualSpec(ALL_BOSSES[0]!.id)!;
  const a = { ...spec, bossId: 'test_a' };
  const b = { ...spec, bossId: 'test_b' };
  try {
    registerBossVisualSpec(a);
    registerBossVisualSpec(b);
    expect(getBossVisualSpecForSector(spec.sectorId)).toBe(b);
    registerBossVisualSpec(a);
    expect(getBossVisualSpecForSector(spec.sectorId)).toBe(a);
  } finally {
    unregisterBossVisualSpec(a.bossId);
    unregisterBossVisualSpec(b.bossId);
  }
});
