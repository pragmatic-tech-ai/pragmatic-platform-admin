import { PlacementState, type PlacementRecord } from '../placement/placement-record.js'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'
import type { IHiveIssuerLabels } from './service-account-issuers.js'

/** Where the placement a hive enrolled from is read (PlacementRegistry). */
export interface IHivePlacements
{
    OfHive(hiveId: string): PlacementRecord | undefined
}

/** Where the hive's own record is read (PlatformDirectory). */
export interface IIssuerHives
{
    GetHive(id: string): PlatformHiveRecord | undefined
}

/**
 * A Hosted hive's issuer label: the label of the placement it enrolled from (the platform's own record), and only while
 * the hive serves: its customer has not left it and its placement is scheduled or placed (not removing, removed, failed,
 * cancelled). A hive that stops serving thereby loses its issuer path, and with it the keys served there.
 */
export class PlacementIssuerLabels implements IHiveIssuerLabels
{
    private static readonly Serving: ReadonlySet<PlacementState> = new Set([PlacementState.Scheduled, PlacementState.Placed])

    public constructor(private readonly placements: IHivePlacements, private readonly hives: IIssuerHives)
    {
    }

    public LabelOfHive(hiveId: string): string | undefined
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined || PlatformHiveRecords.HasLeft(hive))
        {
            return undefined
        }
        const placement = this.placements.OfHive(hiveId)
        return placement !== undefined && PlacementIssuerLabels.Serving.has(placement.state) ? placement.label : undefined
    }
}
