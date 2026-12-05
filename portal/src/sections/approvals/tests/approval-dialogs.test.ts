import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { ControlPlaneClient } from '../../../api-client.js'
import { PortalTestHost } from '../../../shell/tests/portal-test-fixtures.js'
import { ApproveApprovalDialogViewModel } from '../approve-approval-dialog-view-model.js'
import { RefuseApprovalDialogViewModel } from '../refuse-approval-dialog-view-model.js'

describe('RefuseApprovalDialogViewModel', () =>
{
    const host = (): PortalTestHost => new PortalTestHost({} as ControlPlaneClient)

    it('blocks submit on an empty or whitespace reason', () =>
    {
        const h = host()
        const dialog = new RefuseApprovalDialogViewModel(h.Session, h.UseDialogs())
        assert.equal(dialog.ConfirmCommand.CanExecute(), false)
        dialog.Reason = '   '
        assert.equal(dialog.ConfirmCommand.CanExecute(), false)
    })

    it('blocks submit on a reason longer than 500 characters', () =>
    {
        const h = host()
        const dialog = new RefuseApprovalDialogViewModel(h.Session, h.UseDialogs())
        dialog.Reason = 'x'.repeat(500)
        assert.equal(dialog.ConfirmCommand.CanExecute(), true)
        dialog.Reason = 'x'.repeat(501)
        assert.equal(dialog.ConfirmCommand.CanExecute(), false)
    })

    it('submits the trimmed reason', async () =>
    {
        const h = host()
        const dialogs = h.UseDialogs()
        const dialog = new RefuseApprovalDialogViewModel(h.Session, dialogs)
        const opened = dialog.Open('Refuse')
        dialog.Reason = '  no capacity  '
        dialog.ConfirmCommand.Execute()
        assert.equal(await opened, 'no capacity')
    })
})

describe('ApproveApprovalDialogViewModel', () =>
{
    it('confirms with true on one click', async () =>
    {
        const h = new PortalTestHost({} as ControlPlaneClient)
        const dialog = new ApproveApprovalDialogViewModel(h.Session, h.UseDialogs())
        assert.equal(dialog.ConfirmCommand.CanExecute(), true)
        const opened = dialog.Open('Approve')
        dialog.ConfirmCommand.Execute()
        assert.equal(await opened, true)
    })
})
