import type { AdminAckDto, CreateAccountParams, GraphCreateParamsDto, GraphDetailDto, GraphExportDto, GraphLoadParamsDto, GraphLoadedDto, GraphRefParamsDto, GraphSummaryDto, GrantMutationDto, IdentityConfigDto, IssueTokenParams, RevokeTokenParams, SecurityCatalogDto, SecurityChangesDto, SecurityModelDto, ServiceTokenSummaryDto, TeamMemberDto, TokenIssuedDto } from '@pragmatic-tech-ai/pragmatic-protocol'
import type { ConnectorCredentialsStatusDto } from './tenant-plane/connector-credentials-wire.js'
import type { AdminConnectInfo, AdminSnapshot, IAdminProxy } from './tenant-plane/index.js'
import { NoInfraTargetError } from './no-infra-target.js'

/**
 * The admin seam of the environment service. The platform never acts as an environment's Owner (it holds no environment
 * admin connection), so every verb refuses with the plain no-target sentence: an environment's accounts and graphs are
 * administered from its own hive's console.
 */
export class RefusingEnvironmentAdmin implements IAdminProxy
{
    public LoadAdmin(_info: AdminConnectInfo): Promise<AdminSnapshot>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public CreateAccount(_info: AdminConnectInfo, _params: CreateAccountParams): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public DisableAccount(_info: AdminConnectInfo, _principalId: string): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GrantRole(_info: AdminConnectInfo, _mutation: GrantMutationDto): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public RevokeRole(_info: AdminConnectInfo, _mutation: GrantMutationDto): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GetConfig(_info: AdminConnectInfo): Promise<IdentityConfigDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public SetConfig(_info: AdminConnectInfo, _config: IdentityConfigDto): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GetSecurityModel(_info: AdminConnectInfo): Promise<SecurityModelDto | undefined>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public SetSecurityModel(_info: AdminConnectInfo, _securityModel: SecurityModelDto): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GetSecurityCatalog(_info: AdminConnectInfo): Promise<SecurityCatalogDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public ListTeamMembers(_info: AdminConnectInfo, _teamId: string): Promise<TeamMemberDto[]>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public ListSecurityChanges(_info: AdminConnectInfo): Promise<SecurityChangesDto[]>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public CreateGraph(_info: AdminConnectInfo, _params: GraphCreateParamsDto): Promise<GraphSummaryDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public ListGraphs(_info: AdminConnectInfo): Promise<GraphSummaryDto[]>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GetGraph(_info: AdminConnectInfo, _params: GraphRefParamsDto): Promise<GraphDetailDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public DeleteGraph(_info: AdminConnectInfo, _params: GraphRefParamsDto): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public ExportGraph(_info: AdminConnectInfo, _params: GraphRefParamsDto): Promise<GraphExportDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public LoadGraph(_info: AdminConnectInfo, _params: GraphLoadParamsDto): Promise<GraphLoadedDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GetLoadedGraph(_info: AdminConnectInfo): Promise<GraphLoadedDto | null>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public IssueToken(_info: AdminConnectInfo, _params: IssueTokenParams): Promise<TokenIssuedDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public ListTokens(_info: AdminConnectInfo): Promise<ServiceTokenSummaryDto[]>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public RevokeToken(_info: AdminConnectInfo, _params: RevokeTokenParams): Promise<AdminAckDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public SetConnectorCredentials(_info: AdminConnectInfo, _connectorId: string, _credentials: string): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public GetConnectorCredentials(_info: AdminConnectInfo, _connectorId: string): Promise<ConnectorCredentialsStatusDto>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    public InjectSyncedGroup(_info: AdminConnectInfo, _group: string, _members: string[]): Promise<void>
    {
        return RefusingEnvironmentAdmin.Refuse()
    }

    private static Refuse(): Promise<never>
    {
        return Promise.reject(new NoInfraTargetError())
    }
}
