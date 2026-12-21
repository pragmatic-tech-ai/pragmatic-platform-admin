import type { HyperscalerConnection, HyperscalerUpstream, IParentIdpProvisioner, ParentLinkProvision, ParentOperatorSeed } from '../parent-idp-provisioner.js'

/**
 * A complete stand-in for the parent-IdP provisioning seam (IParentIdpProvisioner): every method carries a benign default
 * — the void surface is a no-op and the two returning calls hand back a well-formed, deterministic result — so a concrete
 * double only overrides the handful of calls it exercises or asserts on. A method added to the seam lands here once and
 * every double keeps compiling, instead of each hand-written double drifting (and breaking the build) as the seam grows.
 */
export abstract class FakeParentIdpBase implements IParentIdpProvisioner
{
    public async EnsureOrgRealm(_clientId: string, _displayName: string): Promise<void>
    {
    }

    public async Register(_clientId: string, tenantId: string, hiveId: string): Promise<ParentLinkProvision>
    {
        return {
            clientId: FakeParentIdpBase.ClientIdPrefix + tenantId,
            secret: FakeParentIdpBase.DefaultSecret,
            redirectUri: 'https://' + hiveId + '-idp.test/realms/' + tenantId + '/broker/parent/callback',
            issuer: FakeParentIdpBase.DefaultIssuer,
            groups: [FakeParentIdpBase.OperatorsGroup],
            groupsClaim: undefined,
        }
    }

    public async SetBrokerRedirect(_clientId: string, _tenantId: string, _servingLabel: string, _secret: string): Promise<void>
    {
    }

    public async Deregister(_clientId: string, _tenantId: string): Promise<void>
    {
    }

    public async ConnectHyperscaler(clientId: string, upstream: HyperscalerUpstream): Promise<HyperscalerConnection>
    {
        const realmId = FakeParentIdpBase.RealmPrefix + clientId
        return { realmId, callbackUrl: 'https://login.test/realms/' + realmId + '/broker/' + upstream.kind + '/callback' }
    }

    public PerTenantGroupOf(tenantId: string): string
    {
        return '/tenant-admins/' + tenantId
    }

    public async EnsureOperatorGroup(_clientId: string, _group: string): Promise<void>
    {
    }

    public async SeedOperator(_clientId: string, _account: ParentOperatorSeed): Promise<void>
    {
    }

    public async AddOperatorToGroup(_clientId: string, _principalId: string, _group: string): Promise<void>
    {
    }

    public async RemoveOperatorFromGroup(_clientId: string, _principalId: string, _group: string): Promise<void>
    {
    }

    public async SetOperatorDisabled(_clientId: string, _principalId: string, _disabled: boolean): Promise<void>
    {
    }

    public async RemoveOperatorGroup(_clientId: string, _group: string): Promise<void>
    {
    }

    private static readonly ClientIdPrefix = 'broker-'
    private static readonly RealmPrefix = 'org-'
    private static readonly DefaultSecret = 'x'
    private static readonly DefaultIssuer = 'https://login.test/realms/central'
    private static readonly OperatorsGroup = '/operators'
}
