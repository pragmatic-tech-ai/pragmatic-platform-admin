import { JsonRecordStore, type IRecordMap } from './tenant-plane/index.js'

export type SelectionRecord = {
    id: string
    hiveId: string
    targetVersion: string
    selectedAt: string
}

export class SelectionRegistry extends JsonRecordStore<SelectionRecord>
{
    public static readonly RootKey = 'selections'

    public constructor(location: string | IRecordMap<SelectionRecord>)
    {
        super(location, SelectionRegistry.RootKey)
    }
}
