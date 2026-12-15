import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { ApiError } from '@pragmatic-tech-ai/pragmatic-app-shell'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import { ApproveApprovalDialogViewModel } from './approve-approval-dialog-view-model.js'
import { RefuseApprovalDialogViewModel } from './refuse-approval-dialog-view-model.js'

// The two decisions an approval kind offers over the control plane (a single approval or a group).
// Approving or refusing one approval, as the list rows and the detail page both offer it: Approve is one confirmed
// click, Refuse asks for a reason; each runs the console's existing approve / refuse route under the signed-in
// resolver's session. A 409 (already resolved or expired elsewhere) becomes the one friendly sentence, after `refresh`
// re-reads what changed; any other failure is reported as-is. Once a decision was attempted (whatever its outcome;
// not when the dialog was cancelled) `after` runs, e.g. the header badge's recount.
export interface ApprovalCalls
{
    Approve(id: string): Promise<void>
    Refuse(id: string, reason: string): Promise<void>
}

export class ApprovalResolution
{
    public static readonly AlreadyResolvedMessage = 'This approval was already resolved or expired.'
    private static readonly ApproveTitle = 'Approve request'
    private static readonly RefuseTitle = 'Refuse request'
    private static readonly DialogsUnavailableMessage = 'Dialogs are not available yet. Try again once the page has finished loading.'

    private readonly calls: ApprovalCalls

    public constructor(
        private readonly session: PortalSessionService,
        private readonly dialogs: () => DialogService | undefined,
        private readonly refresh: () => Promise<void>,
        private readonly after: () => Promise<void>,
        calls?: ApprovalCalls)
    {
        this.calls = calls ?? {
            Approve: id => this.session.Client.ApproveApproval(id),
            Refuse: (id, reason) => this.session.Client.RefuseApproval(id, reason),
        }
    }

    // Approves `id` once the operator confirms; true when it was approved.
    public async Approve(id: string): Promise<boolean>
    {
        const dialog = new ApproveApprovalDialogViewModel(this.session, this.RequireDialogs())
        if (await dialog.Open(ApprovalResolution.ApproveTitle) !== true)
        {
            return false
        }
        await this.Decide(() => this.calls.Approve(id))
        return true
    }

    // Refuses `id` with the reason the operator gives; true when it was refused.
    public async Refuse(id: string): Promise<boolean>
    {
        const dialog = new RefuseApprovalDialogViewModel(this.session, this.RequireDialogs())
        const reason = await dialog.Open(ApprovalResolution.RefuseTitle)
        if (reason === undefined)
        {
            return false
        }
        await this.Decide(() => this.calls.Refuse(id, reason))
        return true
    }

    // Runs the decision, then `after` whatever happened.
    private async Decide(action: () => Promise<void>): Promise<void>
    {
        try
        {
            await this.Resolve(action)
        }
        finally
        {
            await this.after()
        }
    }

    private async Resolve(action: () => Promise<void>): Promise<void>
    {
        try
        {
            await action()
        }
        catch (e)
        {
            if (e instanceof ApiError && e.Status === ApiError.ConflictStatus)
            {
                await this.refresh()
                throw new Error(ApprovalResolution.AlreadyResolvedMessage)
            }
            throw e
        }
        await this.refresh()
    }

    private RequireDialogs(): DialogService
    {
        const dialogs = this.dialogs()
        if (dialogs === undefined)
        {
            throw new Error(ApprovalResolution.DialogsUnavailableMessage)
        }
        return dialogs
    }
}
