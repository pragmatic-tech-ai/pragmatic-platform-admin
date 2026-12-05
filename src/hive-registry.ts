import { JsonRecordStore, type IRecordMap, type HiveRecord } from './tenant-plane/index.js'

export class HiveRegistry extends JsonRecordStore<HiveRecord>
{
    public static readonly RootKey = 'hives'

    public constructor(location: string | IRecordMap<HiveRecord>)
    {
        super(location, HiveRegistry.RootKey)
    }
}
