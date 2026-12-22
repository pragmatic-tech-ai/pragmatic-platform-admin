import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ConsoleAddress, ConsoleAddressOption } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { PlatformHiveRecords, type PlatformHiveRecord } from '../platform-records.js'
import { PlacementState, type PlacementRecord } from '../placement/placement-record.js'

/**
 * The two names a hive answers at (C5.2): its console `<label>.hives.pragmatic-tech.ai` and its sign-in service
 * `<label>-idp.hives.pragmatic-tech.ai`, each one label under the hive domain (a single `*.hives` routing rule and
 * one-label tunnel names cover both). The label is the first label of the console's host name.
 */
export class HiveNames
{
    public static readonly IdpSuffix = '-idp'
    public static readonly ChallengePrefix = '_acme-challenge.'
    public static readonly ZoneSuffix = '.' + ConsoleAddress.HiveDomain
    private static readonly LabelSeparator = '.'

    /** The first label of a host name. */
    public static LabelOf(hostName: string): string
    {
        const at = hostName.indexOf(HiveNames.LabelSeparator)
        return at < 0 ? hostName : hostName.slice(0, at)
    }

    /** The console and sign-in names of a console host name on the hive domain. */
    public static OfHost(hostName: string): readonly string[]
    {
        const label = HiveNames.LabelOf(hostName)
        return [ConsoleAddress.SubdomainOf(label), ConsoleAddress.SubdomainOf(label + HiveNames.IdpSuffix)]
    }

    /**
     * The console host a sign-in (idp) host belongs to: the first label's `-idp` suffix removed and the rest of the host
     * kept, so `x-idp.hives.pragmatic-tech.ai` becomes `x.hives.pragmatic-tech.ai`. The host is returned unchanged when its
     * first label is not a sign-in label. A hosted engine seeds its Owner at `owner@<console host>` (the chart's
     * `engine.ownerEmail` default, where `console.baseDomain` equals `console.host`), so a caller that holds only the
     * tenant's sign-in host recovers that address with this.
     */
    public static ConsoleHostOfIdpHost(idpHost: string): string
    {
        const label = HiveNames.LabelOf(idpHost)
        if (!label.endsWith(HiveNames.IdpSuffix))
        {
            return idpHost
        }
        return label.slice(0, label.length - HiveNames.IdpSuffix.length) + idpHost.slice(label.length)
    }

    /** Whether a hive's console answers at one of our names (hive subdomain, plain or relayed), and it has not left. */
    public static ServesSubdomain(hive: PlatformHiveRecord): boolean
    {
        const address = hive.consoleAddress
        return address !== undefined && !PlatformHiveRecords.HasLeft(hive)
            && (address.Option === ConsoleAddressOption.HiveSubdomain || address.Option === ConsoleAddressOption.RelayedHiveSubdomain)
    }

    /** The names a hive record answers at: none unless it serves one of our subdomains. */
    public static Of(hive: PlatformHiveRecord): readonly string[]
    {
        return HiveNames.ServesSubdomain(hive) ? HiveNames.OfHost((hive.consoleAddress as { Host: string }).Host) : []
    }
}

/** The enrolled hives (PlatformDirectory). */
export interface INamedHives
{
    GetHive(id: string): PlatformHiveRecord | undefined
    ListHives(): readonly PlatformHiveRecord[]
}

/** The hosted placements (PlacementRegistry). */
export interface INamedPlacements
{
    List(): readonly PlacementRecord[]
}

/**
 * Who holds which names (C5.2): the hives that serve a subdomain and the hosted placements that were given a label.
 * One name belongs to one holder: a new hive whose names collide with another hive's or a placement's is refused at
 * enrolment (a sign-in name `x-idp` of a hive `x` can never be another hive's console), and a tunnel is admitted only
 * for the names recorded for its issuer.
 */
export class HiveNameBook
{
    /** A placement keeps its label until it is removed or withdrawn. */
    private static readonly Released: ReadonlySet<PlacementState> = new Set([PlacementState.Removed, PlacementState.Cancelled])

    public constructor(private readonly hives: INamedHives, private readonly placements: INamedPlacements)
    {
    }

    /** Whether any of `names` is held by a hive other than `exceptHive` or a placement other than `exceptPlacement`. */
    public Collides(names: readonly string[], exceptHive?: string, exceptPlacement?: string): boolean
    {
        const wanted = new Set(names)
        const held = this.hives.ListHives().some(hive => hive.id !== exceptHive && HiveNames.Of(hive).some(name => wanted.has(name)))
        return held || this.placements.List().some(placement => placement.id !== exceptPlacement && this.NamesOfPlacement(placement).some(name => wanted.has(name)))
    }

    /** The names a hive may announce on its own tunnel: only a relayed hive that no host serves. */
    public NamesForHiveTunnel(hiveId: string): readonly string[]
    {
        const hive = this.hives.GetHive(hiveId)
        if (hive === undefined || hive.consoleAddress?.Option !== ConsoleAddressOption.RelayedHiveSubdomain || hive.placementId !== undefined || PlatformHiveRecords.LevelOf(hive) === HiveLevel.Hosted)
        {
            return []
        }
        return HiveNames.Of(hive)
    }

    /** The names of the hives placed (or being placed) on a host. */
    public NamesForHostTunnel(hostId: string): readonly string[]
    {
        return this.placements.List().filter(placement => placement.hostId === hostId && HiveNameBook.Holds(placement)).flatMap(placement => this.NamesOfPlacement(placement))
    }

    /** The names a placement holds (none once it was removed or withdrawn). */
    public NamesOfPlacement(placement: PlacementRecord): readonly string[]
    {
        return placement.hiveHostName === undefined || HiveNameBook.Released.has(placement.state) ? [] : HiveNames.OfHost(placement.hiveHostName)
    }

    private static Holds(placement: PlacementRecord): boolean
    {
        return placement.state === PlacementState.Scheduled || placement.state === PlacementState.Placed || placement.state === PlacementState.Removing
    }
}
