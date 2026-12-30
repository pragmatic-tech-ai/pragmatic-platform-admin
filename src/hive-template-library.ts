import { JsonRecordStore, type IRecordMap } from './tenant-plane/index.js'

/**
 * The hive template library: the operator-managed catalog of deployable templates and the sources it draws from.
 *
 * A hive places instances of TEMPLATES; the pragmatic environment is one template (`pragmatic-env`). A template is a
 * payload (one or more Helm/OCI components) plus a thin manifest — a parameter schema, placement needs, the platform
 * capabilities it opts into, and a governance default tier. Templates come from SOURCES: the shipped global source
 * (upstream, read-only), the org's own local catalog (authored in platform-admin), and any extra sources a platform
 * admin configures. This module holds the records and the resolver; the control-plane host mounts the routes over it,
 * reads open to any operator and every mutation to operator.full (the "platform admins only" rule).
 *
 * Deploying an instance of a template onto a hive is a separate, object-tag-governed action and does not live here;
 * this library manages the catalog and its sources only.
 */

/** A platform seam a template opts into; a bare workload declares none, a pragmatic env declares them all. */
export enum TemplateCapability
{
    Identity = 'identity',
    Ingress = 'ingress',
    Graph = 'graph',
    Persistence = 'persistence',
    Egress = 'egress',
}

/** A template's default governance tier, folded with the target object's tags when an instance is deployed. */
export enum GovernanceTier
{
    Autonomous = 'autonomous',
    Supervised = 'supervised',
}

/** The packaging of a template's payload. */
export enum TemplatePayloadKind
{
    Helm = 'helm',
}

/** The type of a template parameter the instance fills at deploy time. */
export enum TemplateParameterType
{
    String = 'string',
    Number = 'number',
    Boolean = 'boolean',
    Enum = 'enum',
}

/** The kind of a template source: an OCI registry that carries template charts, or an image catalog (Docker Hub). */
export enum TemplateSourceKind
{
    Oci = 'oci',
    DockerHub = 'docker-hub',
}

/**
 * Where a template (or source) sits: the shipped global source, the org's local catalog, an admin-configured source,
 * or a shipped predefined source (built in but not the pragmatic global catalog — e.g. the Docker Hub image catalog).
 */
export enum TemplateSourceScope
{
    Global = 'global',
    OrgCatalog = 'org-catalog',
    Configured = 'configured',
    Predefined = 'predefined',
}

/** One component of a template's payload (a chart, pinned by digest). A multi-component template has several. */
export interface TemplateComponent
{
    name: string
    chart: string
    digest?: string
}

/** One typed parameter an instance fills. */
export interface TemplateParameter
{
    name: string
    type: TemplateParameterType
    required: boolean
    default?: string
    values?: readonly string[]
    help?: string
}

/** A template's placement needs. */
export interface TemplatePlacement
{
    slots: number
    cpu?: string
    memory?: string
    singleton: boolean
}

/** A template as stored in the org catalog (and the shape of a built-in global template). */
export interface HiveTemplateRecord
{
    id: string
    version: string
    displayName: string
    description?: string
    payload: { kind: TemplatePayloadKind; components: readonly TemplateComponent[] }
    parameters: readonly TemplateParameter[]
    placement: TemplatePlacement
    capabilities: readonly TemplateCapability[]
    governance: { defaultTier: GovernanceTier }
    updatedAt: string
}

/** A template as answered to the console: the record plus which source it came from and whether it can be edited. */
export interface HiveTemplateDto extends HiveTemplateRecord
{
    sourceId: string
    scope: TemplateSourceScope
    readOnly: boolean
}

/** An admin-configured source as stored (the built-in global/org-catalog sources are not stored). */
export interface TemplateSourceRecord
{
    id: string
    displayName: string
    kind: TemplateSourceKind
    endpoint: string
    credentialRef?: string
    enabled: boolean
}

/** A source as answered to the console: its record fields plus scope, whether it is built-in, and its resolved count. */
export interface TemplateSourceDto
{
    id: string
    displayName: string
    kind: TemplateSourceKind
    endpoint: string
    credentialRef?: string
    enabled: boolean
    scope: TemplateSourceScope
    builtIn: boolean
    templateCount: number
}

/** The org's local catalog of authored templates (one row per template id). */
export class HiveTemplateCatalog extends JsonRecordStore<HiveTemplateRecord>
{
    public static readonly RootKey = 'hive_templates'

    public constructor(location: string | IRecordMap<HiveTemplateRecord>)
    {
        super(location, HiveTemplateCatalog.RootKey)
    }
}

/** The org's admin-configured template sources (one row per source id). */
export class TemplateSourceRegistry extends JsonRecordStore<TemplateSourceRecord>
{
    public static readonly RootKey = 'template_sources'

    public constructor(location: string | IRecordMap<TemplateSourceRecord>)
    {
        super(location, TemplateSourceRegistry.RootKey)
    }
}

/** Thrown when a mutation targets a read-only (built-in) template or source; the host maps it to 409. */
export class TemplateLibraryConflictError extends Error
{
    public static readonly Name = 'TemplateLibraryConflictError'

    public constructor(message: string)
    {
        super(message)
        this.name = TemplateLibraryConflictError.Name
    }
}

/**
 * The resolver over the catalog and sources. It composes the built-in global source (shipped templates such as
 * `pragmatic-env`, read-only), the org's local catalog, and the admin-configured sources into the views the console
 * reads. Configured external sources are listed and counted, but their remote templates are not fetched in v1 (no OCI
 * client yet) — the template list resolves the global source and the local catalog.
 */
export class HiveTemplateLibrary
{
    /** The built-in global source: the shipped, upstream catalog (read-only). */
    public static readonly GlobalSourceId = 'pragmatic'
    /** The first catalog entry: the pragmatic engine environment. Every environment is an instance of this template, and
     *  `platform.hive.deploy-template` of this id is the generalised form of `platform.environment.create`. */
    public static readonly PragmaticEnvTemplateId = 'pragmatic-env'
    /** A shipped, capability-light non-engine template: a single public image with only the ingress capability. The
     *  proof that the template path deploys ANY workload, and the live target an agent deploys onto a disposable hive to
     *  verify the generalised deploy end to end (it is NOT the engine, so it exercises the agent's generic install path). */
    public static readonly ProofAppTemplateId = 'proof-app'
    /** The built-in local source: the org's own authored catalog. */
    public static readonly OrgCatalogSourceId = 'org-catalog'
    /** A predefined source: the Docker Hub public image catalog (built in, always on, not removable). */
    public static readonly DockerHubSourceId = 'docker-hub'
    private static readonly GlobalSourceName = 'Pragmatic (global)'
    private static readonly OrgCatalogSourceName = 'Org catalog'
    private static readonly OrgCatalogEndpoint = 'local'
    private static readonly DockerHubSourceName = 'Docker Hub'
    private static readonly DockerHubEndpoint = 'docker.io'
    private static readonly ReadOnlyTemplateMessage = 'This template comes from a read-only source and cannot be removed here.'
    private static readonly ReservedSourceMessage = 'A built-in source cannot be removed.'
    private static readonly BuiltInSourceIds: readonly string[] = [HiveTemplateLibrary.GlobalSourceId, HiveTemplateLibrary.OrgCatalogSourceId, HiveTemplateLibrary.DockerHubSourceId]

    public constructor(private readonly catalog: HiveTemplateCatalog, private readonly sources: TemplateSourceRegistry)
    {
    }

    /** Loads both backing stores (called once at boot, before the host listens). */
    public async Load(): Promise<void>
    {
        await this.catalog.Load()
        await this.sources.Load()
    }

    /** The resolved catalog across the org's sources: the global source first, then the org's own templates. */
    public ListTemplates(): readonly HiveTemplateDto[]
    {
        const global = HiveTemplateLibrary.GlobalTemplates().map(record => this.Dto(record, HiveTemplateLibrary.GlobalSourceId, TemplateSourceScope.Global, true))
        const local = this.catalog.List().map(record => this.Dto(record, HiveTemplateLibrary.OrgCatalogSourceId, TemplateSourceScope.OrgCatalog, false))
        return [...global, ...local]
    }

    /** One template by id (global source first, then the org catalog); undefined when none. */
    public GetTemplate(id: string): HiveTemplateDto | undefined
    {
        return this.ListTemplates().find(template => template.id === id)
    }

    /** Publishes (creates or replaces) a template in the org's local catalog, stamping its update time. */
    public async PublishTemplate(record: HiveTemplateRecord): Promise<HiveTemplateDto>
    {
        const stored: HiveTemplateRecord = { ...record, updatedAt: new Date().toISOString() }
        await this.catalog.Put(stored)
        return this.Dto(stored, HiveTemplateLibrary.OrgCatalogSourceId, TemplateSourceScope.OrgCatalog, false)
    }

    /** Removes an org-catalog template. Refuses a built-in (global) template with a conflict. */
    public async DeleteTemplate(id: string): Promise<void>
    {
        if (HiveTemplateLibrary.GlobalTemplates().some(template => template.id === id))
        {
            throw new TemplateLibraryConflictError(HiveTemplateLibrary.ReadOnlyTemplateMessage)
        }
        await this.catalog.Remove(id)
    }

    /** The sources the org sees: the two built-ins, then the admin-configured sources, each with its resolved count. */
    public ListSources(): readonly TemplateSourceDto[]
    {
        const globalCount = HiveTemplateLibrary.GlobalTemplates().length
        const localCount = this.catalog.List().length
        const builtIns: readonly TemplateSourceDto[] = [
            { id: HiveTemplateLibrary.GlobalSourceId, displayName: HiveTemplateLibrary.GlobalSourceName, kind: TemplateSourceKind.Oci, endpoint: HiveTemplateLibrary.GlobalEndpoint(), enabled: true, scope: TemplateSourceScope.Global, builtIn: true, templateCount: globalCount },
            { id: HiveTemplateLibrary.OrgCatalogSourceId, displayName: HiveTemplateLibrary.OrgCatalogSourceName, kind: TemplateSourceKind.Oci, endpoint: HiveTemplateLibrary.OrgCatalogEndpoint, enabled: true, scope: TemplateSourceScope.OrgCatalog, builtIn: true, templateCount: localCount },
        ]
        const configured = this.sources.List().map(source => this.SourceDto(source))
        return [...builtIns, ...HiveTemplateLibrary.PredefinedSources(), ...configured]
    }

    /**
     * The shipped predefined sources beyond the pragmatic global catalog: built in and always on, but image catalogs
     * rather than template registries. For now the single Docker Hub entry — a source an admin picks a component's
     * image from; its images are not enumerated as templates (its count is 0). Growing this list adds a predefined source.
     */
    public static PredefinedSources(): readonly TemplateSourceDto[]
    {
        return [
            {
                id: HiveTemplateLibrary.DockerHubSourceId,
                displayName: HiveTemplateLibrary.DockerHubSourceName,
                kind: TemplateSourceKind.DockerHub,
                endpoint: HiveTemplateLibrary.DockerHubEndpoint,
                enabled: true,
                scope: TemplateSourceScope.Predefined,
                builtIn: true,
                templateCount: 0,
            },
        ]
    }

    /** Adds (or replaces) an admin-configured source. Refuses a built-in id with a conflict. */
    public async AddSource(record: TemplateSourceRecord): Promise<TemplateSourceDto>
    {
        if (HiveTemplateLibrary.BuiltInSourceIds.includes(record.id))
        {
            throw new TemplateLibraryConflictError(HiveTemplateLibrary.ReservedSourceMessage)
        }
        await this.sources.Put(record)
        return this.SourceDto(record)
    }

    /** Removes an admin-configured source. Refuses a built-in source with a conflict. */
    public async RemoveSource(id: string): Promise<void>
    {
        if (HiveTemplateLibrary.BuiltInSourceIds.includes(id))
        {
            throw new TemplateLibraryConflictError(HiveTemplateLibrary.ReservedSourceMessage)
        }
        await this.sources.Remove(id)
    }

    /** Enables or disables an admin-configured source. Refuses a built-in source with a conflict; a no-op when unknown. */
    public async SetSourceEnabled(id: string, enabled: boolean): Promise<TemplateSourceDto | undefined>
    {
        if (HiveTemplateLibrary.BuiltInSourceIds.includes(id))
        {
            throw new TemplateLibraryConflictError(HiveTemplateLibrary.ReservedSourceMessage)
        }
        const source = this.sources.Get(id)
        if (source === undefined)
        {
            return undefined
        }
        const next: TemplateSourceRecord = { ...source, enabled }
        await this.sources.Put(next)
        return this.SourceDto(next)
    }

    private Dto(record: HiveTemplateRecord, sourceId: string, scope: TemplateSourceScope, readOnly: boolean): HiveTemplateDto
    {
        return { ...record, sourceId, scope, readOnly }
    }

    private SourceDto(source: TemplateSourceRecord): TemplateSourceDto
    {
        return { ...source, scope: TemplateSourceScope.Configured, builtIn: false, templateCount: 0 }
    }

    private static GlobalEndpoint(): string
    {
        return 'oci://ghcr.io/pragmatic-tech-ai'
    }

    /**
     * The shipped global templates: the `pragmatic-env` engine entry (every environment is an instance of it) plus the
     * capability-light `proof-app` — a non-engine proof that the template path deploys any workload. Both are read-only to
     * the operator; a later release grows this set / resolves it from the release manifest.
     *
     * `governance.defaultTier` is the template's DECLARED governance tier (catalogue metadata the console shows). It does
     * NOT drive the deploy ceiling: `platform.hive.deploy-template` is an Autonomous-ceiling action folded (Min) with the
     * TARGET hive's object tags, so EVERY template deploys autonomously onto a disposable hive and supervised onto an
     * untagged/production one — exactly as `platform.environment.create` does. The tier is informational until a later
     * slice gives it a per-target role.
     */
    public static GlobalTemplates(): readonly HiveTemplateRecord[]
    {
        return [
            {
                id: HiveTemplateLibrary.PragmaticEnvTemplateId,
                version: '1.0.0',
                displayName: 'Pragmatic environment',
                description: 'A TODL + graph environment — the pragmatic engine. The first catalog entry; every environment is an instance of this template.',
                payload: { kind: TemplatePayloadKind.Helm, components: [{ name: 'engine', chart: 'oci://ghcr.io/pragmatic-tech-ai/charts/pragmatic-engine' }] },
                parameters: [
                    { name: 'sizing', type: TemplateParameterType.Enum, required: false, default: 's', values: ['s', 'm', 'l'], help: 'Resource sizing for the environment.' },
                    { name: 'console.host', type: TemplateParameterType.String, required: true, help: 'The console host for the environment.' },
                    { name: 'console.baseDomain', type: TemplateParameterType.String, required: true, help: 'The base domain the console is served under.' },
                ],
                placement: { slots: 1, singleton: false },
                capabilities: [TemplateCapability.Identity, TemplateCapability.Ingress, TemplateCapability.Graph, TemplateCapability.Persistence],
                governance: { defaultTier: GovernanceTier.Autonomous },
                updatedAt: '1970-01-01T00:00:00.000Z',
            },
            {
                id: HiveTemplateLibrary.ProofAppTemplateId,
                version: '1.0.0',
                displayName: 'Proof app',
                description: 'A capability-light single-image web app — the non-engine proof that the template path deploys any workload. The target an agent deploys onto a disposable hive to verify the generalised deploy end to end.',
                payload: { kind: TemplatePayloadKind.Helm, components: [{ name: 'app', chart: 'docker.io/library/nginx' }] },
                parameters: [],
                placement: { slots: 1, singleton: false },
                capabilities: [TemplateCapability.Ingress],
                // Declared Supervised — yet it still deploys autonomously onto a DISPOSABLE hive, because the deploy ceiling
                // follows the target's tags, not this tier. That is exactly the disposable-autonomy the proof demonstrates.
                governance: { defaultTier: GovernanceTier.Supervised },
                updatedAt: '1970-01-01T00:00:00.000Z',
            },
        ]
    }
}
