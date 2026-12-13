import { RequestType } from 'vscode-jsonrpc'

/** Wire params of the environment's connector-secret set: the connector's secret reference and the secret itself. */
export interface SetConnectorCredentialsParams
{
    connectorId: string
    credentials: string
}

/** Wire params of the environment's connector-credentials status read. */
export interface GetConnectorCredentialsParams
{
    connectorId: string
}

/** The non-secret read-back: which connector, and whether a secret is stored. Never the secret. */
export interface ConnectorCredentialsStatusDto
{
    connectorId: string
    configured: boolean
}

/** Acknowledgement of a connector-credentials write. */
export interface ConnectorCredentialsAckDto
{
    ok: true
}

// TODO(promote): move ConnectorCredentialsProtocol into @pragmatic-tech-ai/pragmatic-protocol AdminProtocol and delete these copies
/** The environment server's connector-credentials JSON-RPC methods (declared beside their server; the method strings must match it). */
export class ConnectorCredentialsProtocol
{
    public static readonly Set = new RequestType<SetConnectorCredentialsParams, ConnectorCredentialsAckDto, void>('admin/connector-credentials/set')
    public static readonly Get = new RequestType<GetConnectorCredentialsParams, ConnectorCredentialsStatusDto, void>('admin/connector-credentials/get')
}
