import { JsonRecordStore, type IRecordMap, type TenantRecord } from './tenant-plane/index.js'

export class TenantRegistry extends JsonRecordStore<TenantRecord>
{
    public static readonly RootKey = 'tenants'

    public constructor(location: string | IRecordMap<TenantRecord>)
    {
        super(location, TenantRegistry.RootKey)
    }
}
