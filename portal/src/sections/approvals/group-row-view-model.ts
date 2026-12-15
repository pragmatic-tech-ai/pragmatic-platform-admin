import { RelayCommand } from '@pragmatic-tech-ai/mural/runtime'
import { Observable } from '@pragmatic-tech-ai/todl-runtime'
import { PortalDates } from '../../portal-dates.js'
import type { GroupApprovalDto } from '../../portal-types.js'

// One group approval in the queue: how many actions it freezes, when it was submitted and expires, and its status. Its
// action opens the group's detail, where it is approved or refused as a unit.
export class GroupRowViewModel extends Observable
{
    private static readonly ItemsSuffixOne = ' action'
    private static readonly ItemsSuffixMany = ' actions'

    private readonly openCommand: RelayCommand

    public constructor(public readonly Group: GroupApprovalDto, open: RelayCommand)
    {
        super()
        this.openCommand = new RelayCommand(() => open.Execute(this))
    }

    // "Group of 3 actions" (the open action's label).
    public get TitleLabel(): string
    {
        const count = this.Group.items.length
        return 'Group of ' + String(count) + (count === 1 ? GroupRowViewModel.ItemsSuffixOne : GroupRowViewModel.ItemsSuffixMany)
    }

    public get SubmittedLabel(): string
    {
        return PortalDates.DateTimeLabel(this.Group.submittedAt)
    }

    public get ExpiresLabel(): string
    {
        return PortalDates.DateTimeLabel(this.Group.expiresAt)
    }

    public get StatusLabel(): string
    {
        return this.Group.status
    }

    public get OpenCommand(): RelayCommand
    {
        return this.openCommand
    }
}
