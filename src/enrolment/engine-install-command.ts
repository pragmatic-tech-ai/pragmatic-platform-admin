import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { ConsoleAddress, ConsoleAddressOption, ProtocolNames } from '@pragmatic-tech-ai/pragmatic-hive-protocol'

/** The release named in an install command is not a release version (it would not be safe on a command line). */
export class InvalidInstallReleaseError extends Error
{
    private static readonly ErrorName = 'InvalidInstallReleaseError'
    private static readonly Text = 'Not a platform release version'

    public constructor()
    {
        super(InvalidInstallReleaseError.Text)
        this.name = InvalidInstallReleaseError.ErrorName
    }
}

/** The tenant named in an install command is not a chart `tenant.id` (it would not be safe on a command line). */
export class InvalidInstallTenantError extends Error
{
    private static readonly ErrorName = 'InvalidInstallTenantError'
    private static readonly Text = 'Not a tenant id the engine chart takes'

    public constructor()
    {
        super(InvalidInstallTenantError.Text)
        this.name = InvalidInstallTenantError.ErrorName
    }
}

/** The label named in a relayed install command is not a single hive-subdomain label (it would not be a safe host). */
export class InvalidInstallLabelError extends Error
{
    private static readonly ErrorName = 'InvalidInstallLabelError'
    private static readonly Text = 'Not a hive subdomain label'

    public constructor()
    {
        super(InvalidInstallLabelError.Text)
        this.name = InvalidInstallLabelError.ErrorName
    }
}

/**
 * The public, secret-free command a customer runs to install the engine: the pragmatic-engine Helm chart at the
 * platform release the tenant admits, into `pragmatic-system`, naming the tenant (the realm id of the engine's sign-in
 * service from its first start) and placeholders for the console host and the TLS Secret (a kubernetes.io/tls Secret the
 * customer creates in pragmatic-system, covering the console, the sign-in service and *.<base domain>); a Standalone hive also sets
 * `level=standalone`. It never carries a code or a secret (the enrolment code is typed into the engine's console).
 */
export class EngineInstallCommand
{
    public static readonly Chart = 'oci://ghcr.io/pragmatic-tech-ai/charts/pragmatic-engine'
    private static readonly Install = 'helm install pragmatic-engine '
    private static readonly VersionFlag = ' --version '
    private static readonly Namespace = ' --namespace pragmatic-system --create-namespace'
    private static readonly StandaloneFlag = ' --set level=standalone'
    private static readonly TenantFlag = ' --set tenant.id='
    /** The literal placeholders the customer replaces: their console's host, and the TLS Secret that covers it (no shell metacharacters). */
    public static readonly ConsoleHostPlaceholder = 'YOUR-CONSOLE-HOST'
    public static readonly TlsSecretPlaceholder = 'YOUR-TLS-SECRET'
    private static readonly ConsoleHostFlag = ' --set console.host='
    private static readonly TlsSecretFlag = ' --set tls.secretName='
    private static readonly ConnectedFlag = ' --set level=connected --set hosted=false'
    private static readonly RelayedAddressFlag = ' --set console.address=' + ConsoleAddressOption.RelayedHiveSubdomain
    private static readonly SelfSignedFlag = ' --set tls.mode=self-signed'
    private static readonly ReleasePattern = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/
    /** The chart's `tenant.id` (values.schema.json). */
    private static readonly TenantPattern = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/

    public static For(level: HiveLevel, release: string, tenantId: string): string
    {
        const E = EngineInstallCommand
        E.Checked(release, tenantId)
        const command = E.Install + E.Chart + E.VersionFlag + release + E.Namespace + E.TenantFlag + tenantId + E.ConsoleHostFlag + E.ConsoleHostPlaceholder + E.TlsSecretFlag + E.TlsSecretPlaceholder
        return level === HiveLevel.Standalone ? command + E.StandaloneFlag : command
    }

    /**
     * The relayed-hive-subdomain command (C5.2 follow-up B): a connected hive reached at `<label>.hives.pragmatic-tech.ai`
     * through the agent's tunnel, so the console host is ours (no placeholder), the TLS Secret is not the customer's
     * (self-signed mints only the in-cluster CA; the agent orders the public certificate) and ACME is the chart's
     * production default.
     */
    public static Relayed(level: HiveLevel.Enrolled | HiveLevel.Delegated, release: string, tenantId: string, label: string): string
    {
        const E = EngineInstallCommand
        if (!ProtocolNames.Label.test(label))
        {
            throw new InvalidInstallLabelError()
        }
        E.Checked(release, tenantId)
        return E.Install + E.Chart + E.VersionFlag + release + E.Namespace + E.ConnectedFlag + E.TenantFlag + tenantId
            + E.ConsoleHostFlag + ConsoleAddress.SubdomainOf(label) + E.RelayedAddressFlag + E.SelfSignedFlag
    }

    private static Checked(release: string, tenantId: string): void
    {
        if (!EngineInstallCommand.ReleasePattern.test(release))
        {
            throw new InvalidInstallReleaseError()
        }
        if (!EngineInstallCommand.TenantPattern.test(tenantId))
        {
            throw new InvalidInstallTenantError()
        }
    }
}
