import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import type { GroupApprovalItemDto } from '../../portal-types.js'

// One action of a group approval, as a row of the detail's ordered item list: its 1-based position in the frozen
// order, the console it runs on, the catalogue action, the exact method and path, and the server's secret-free
// preview as a compact one-line summary of the target / body.
export class GroupItemRowViewModel extends Observable
{
    private static readonly Space = ' '
    private static readonly Ellipsis = '...'
    private static readonly Whitespace = /\s+/g
    private static readonly SummaryMax = 160

    public constructor(public readonly Position: number, public readonly Item: GroupApprovalItemDto)
    {
        super()
    }

    // The 1-based position, as shown ("1", "2", ...).
    public get PositionLabel(): string
    {
        return String(this.Position)
    }

    public get ConsoleLabel(): string
    {
        return this.Item.console
    }

    public get ActionLabel(): string
    {
        return this.Item.action
    }

    public get MethodPathLabel(): string
    {
        return this.Item.method + GroupItemRowViewModel.Space + this.Item.path
    }

    // The preview collapsed to one line and cut at SummaryMax characters.
    public get SummaryLabel(): string
    {
        const flat = this.Item.preview.replace(GroupItemRowViewModel.Whitespace, GroupItemRowViewModel.Space).trim()
        const max = GroupItemRowViewModel.SummaryMax
        return flat.length <= max ? flat : flat.slice(0, max) + GroupItemRowViewModel.Ellipsis
    }
}
