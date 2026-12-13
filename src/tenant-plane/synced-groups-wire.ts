import { RequestType } from 'vscode-jsonrpc'

/** Wire params of the environment's synced-group injection: the IdP group id and the full set of principal ids in it. */
export interface InjectSyncedGroupParams
{
    group: string
    members: string[]
}

/** Acknowledgement of a synced-group injection. */
export interface InjectSyncedGroupAckDto
{
    ok: true
}

// TODO(promote): move SyncedGroupsProtocol into @pragmatic-tech-ai/pragmatic-protocol AdminProtocol and delete these copies
/** The environment server's synced-group JSON-RPC method (declared beside its server; the method string must match it). */
export class SyncedGroupsProtocol
{
    public static readonly Inject = new RequestType<InjectSyncedGroupParams, InjectSyncedGroupAckDto, void>('admin/synced-groups/inject')
}
